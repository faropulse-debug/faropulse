import { createClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { MIN_PASSWORD, readToken } from '@/lib/invitations'
import type { PasswordLinkRow } from '@/lib/password-links'

const answer = (status: number, error: string) => NextResponse.json({ error }, { status })
const GONE = 'Este enlace ya no sirve. Pedile uno nuevo a FaroPulse.'
const FAILED = 'No se pudo cambiar la clave. Probá de nuevo.'

/**
 * Cambia la clave de la cuenta del enlace. No mira la sesión del navegador: puede ser de otra persona.
 *
 * Hay que escribir el correo de la cuenta: si el enlace le llega a otro, con tenerlo no alcanza.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const token = readToken(body?.token), password = body?.password
  if (!token) return answer(410, GONE)
  if (typeof body.correo !== 'string') return answer(400, 'Escribí tu correo.')
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) return answer(400, `La clave necesita al menos ${MIN_PASSWORD} caracteres.`)
  if (password.length > 200) return answer(400, 'Esa clave es demasiado larga.')

  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data, error } = await svc.rpc('password_link_info', { p_token: token })
  if (error) { console.error('[clave/cambiar] info', error.code); return answer(503, FAILED) }
  const info = data as PasswordLinkRow | null
  if (info?.estado !== 'vigente' || !info.correo) return answer(410, GONE)
  if (body.correo.trim().toLowerCase() !== info.correo) return answer(403, 'Ese no es el correo de la cuenta. Revisá que esté bien escrito.')

  // Desde acá el enlace está gastado y no queda ninguna sesión abierta.
  const used = await svc.rpc('use_password_link', { p_token: token })
  if (used.error) {
    if (used.error.code === 'P0001') return answer(410, GONE)
    console.error('[clave/cambiar] uso', used.error.code)
    return answer(503, FAILED)
  }
  const userId = used.data as string
  const changed = await svc.auth.admin.updateUserById(userId, { password })
  if (changed.error) {
    const { error: kept } = await svc.rpc('release_password_link', { p_token: token })
    if (kept) console.error('[clave/cambiar] el enlace quedó gastado', kept.code)
    if (changed.error.code === 'weak_password') return answer(400, 'Esa clave es muy fácil de adivinar. Elegí otra.')
    console.error('[clave/cambiar] clave', changed.error.code)
    return answer(503, FAILED)
  }
  // Por si alguien entró con la clave anterior justo en el medio.
  const closed = await svc.rpc('end_user_sessions', { p_user_id: userId })
  if (closed.error) {
    console.error('[clave/cambiar] sesiones', closed.error.code)
    return answer(500, 'Tu clave ya cambió, pero no pudimos confirmar que se cerraran las sesiones abiertas. Avisale a FaroPulse.')
  }
  return NextResponse.json({ ok: true })
}
