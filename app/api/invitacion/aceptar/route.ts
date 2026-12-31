import { createClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { MIN_PASSWORD, readToken, type InvitationRow } from '@/lib/invitations'

const answer = (status: number, error: string) => NextResponse.json({ error }, { status })
const GONE = 'Este enlace ya no sirve. Pedí uno nuevo.'
const FAILED = 'No se pudo completar. Probá de nuevo.'
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

/**
 * Acepta una invitación. Sin cuenta, la crea con la clave elegida. Con cuenta, hay que
 * ingresar con la clave de siempre: tener el enlace no alcanza para entrar a una cuenta ajena.
 *
 * La persona escribe su correo y tiene que ser el de la invitación. Si quien invitó lo cargó
 * mal, no se crea una cuenta a nombre de otro, que después podría recuperar su clave.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const token = readToken(body?.token), password = body?.password
  if (!token) return answer(410, GONE)
  if (typeof body.correo !== 'string') return answer(400, 'Escribí tu correo.')
  if (typeof password !== 'string' || !password || password.length > 200) return answer(400, 'Escribí tu clave.')
  // Antes de mirar si la cuenta existe: la respuesta es la misma en los dos casos.
  if (password.length < MIN_PASSWORD) return answer(400, `La clave necesita al menos ${MIN_PASSWORD} caracteres. Si ya tenés cuenta y la tuya es más corta, escribile a FaroPulse.`)

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth })
  const { data, error } = await svc.rpc('invitation_info', { p_token: token })
  if (error) { console.error('[invitacion/aceptar] info', error.code); return answer(503, FAILED) }
  const info = data as InvitationRow | null
  if (info?.estado !== 'vigente' || !info.correo) return answer(410, GONE)
  if (body.correo.trim().toLowerCase() !== info.correo) {
    return answer(403, 'La invitación se hizo con otro correo. Si el tuyo está bien escrito, pedile a quien te invitó que lo corrija.')
  }

  let userId: string, isNew = false
  if (info.tiene_cuenta) {
    const db = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth })
    const signIn = await db.auth.signInWithPassword({ email: info.correo, password })
    if (signIn.error) {
      if (signIn.error.code === 'invalid_credentials') return answer(401, 'Ya tenés una cuenta con ese correo. Escribí tu clave de siempre. Si no la recordás, escribile a FaroPulse.')
      console.error('[invitacion/aceptar] ingreso', signIn.error.code)
      return answer(503, FAILED)
    }
    userId = signIn.data.user.id
    // Cierra todas las sesiones de la cuenta: quien haya entrado antes en otro lado no llega al
    // acceso nuevo. check_open_session() las rechaza desde este momento.
    const { error: open } = await db.auth.signOut({ scope: 'global' })
    if (open) { console.error('[invitacion/aceptar] sesiones', open.code); return answer(503, FAILED) }
  } else {
    const created = await svc.auth.admin.createUser({ email: info.correo, password, email_confirm: true })
    if (created.error) {
      if (created.error.code === 'weak_password') return answer(400, 'Esa clave es muy fácil de adivinar. Elegí otra.')
      if (created.error.code === 'email_exists') return answer(409, 'Tu cuenta ya se creó. Recargá la página para seguir.')
      console.error('[invitacion/aceptar] cuenta', created.error.code)
      return answer(503, FAILED)
    }
    userId = created.data.user.id
    isNew = true
  }

  const accepted = await svc.rpc('accept_invitation', { p_token: token, p_user_id: userId })
  if (accepted.error) {
    // El enlace venció o se renovó en el medio: no queda una cuenta sin acceso. Si ya tiene
    // alguno, por otro pedido, la base no deja borrarla.
    if (isNew) {
      const { error: left } = await svc.auth.admin.deleteUser(userId)
      if (left) console.error('[invitacion/aceptar] quedó la cuenta', left.code)
    }
    if (accepted.error.code === 'FR409') return answer(409, accepted.error.message)
    if (accepted.error.code === 'P0001') return answer(410, GONE)
    console.error('[invitacion/aceptar] acceso', accepted.error.code)
    return answer(503, FAILED)
  }
  return NextResponse.json({ ok: true })
}
