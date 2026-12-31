import { createClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { readToken, type InvitationRow } from '@/lib/invitations'

/** Qué ofrece un enlace de invitación. No lo gasta. El código viene en el cuerpo, no en la dirección. */
export async function POST(req: NextRequest) {
  const token = readToken((await req.json().catch(() => null))?.token)
  if (!token) return NextResponse.json({ estado: 'no_existe' })
  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await svc.rpc('invitation_info', { p_token: token })
  if (error) {
    console.error('[invitacion]', error.code)
    return NextResponse.json({ error: 'No se pudo comprobar' }, { status: 503 })
  }
  const info: InvitationRow = { ...(data as InvitationRow | null ?? { estado: 'no_existe' as const }) }
  delete info.correo
  delete info.tiene_cuenta
  return NextResponse.json(info)
}
