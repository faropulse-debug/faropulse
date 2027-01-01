import { createClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { readToken } from '@/lib/invitations'
import type { PasswordLinkRow } from '@/lib/password-links'

/** Si un enlace de clave sirve, sin decir de quién es. No lo gasta. El código viene en el cuerpo, no en la dirección. */
export async function POST(req: NextRequest) {
  const token = readToken((await req.json().catch(() => null))?.token)
  if (!token) return NextResponse.json({ estado: 'no_existe' })
  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await svc.rpc('password_link_info', { p_token: token })
  if (error) {
    console.error('[clave]', error.code)
    return NextResponse.json({ error: 'No se pudo comprobar' }, { status: 503 })
  }
  return NextResponse.json({ estado: (data as PasswordLinkRow | null)?.estado ?? 'no_existe' })
}
