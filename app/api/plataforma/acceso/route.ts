import { NextResponse, type NextRequest } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { isPlatformAccount } from '@/lib/platform-admin'

/** Antes de pedir la doble verificación: ¿esta cuenta administra la plataforma? */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req)
  if (auth instanceof Response) return auth
  try {
    return NextResponse.json({ plataforma: await isPlatformAccount(auth.userId) })
  } catch (err) {
    console.error('[plataforma/acceso]', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'No se pudo comprobar' }, { status: 503 })
  }
}
