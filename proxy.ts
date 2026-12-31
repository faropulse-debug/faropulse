import { createServerClient } from '@supabase/ssr'
import { createClient }       from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import type { Role } from '@/types/auth'
import { rolesForPath } from '@/lib/page-access'
import { isPlatformAccount } from '@/lib/platform-admin'

const PUBLIC_ROUTES      = ['/login', '/forgot-password', '/reset-password']
const PUBLIC_API_PREFIXES = ['/api/health']
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const PLATFORM_UNAVAILABLE = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>FaroPulse</title>
<body style="margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:16px;padding:16px;background:#0a0c0f;color:#e5e7eb;font-family:sans-serif;text-align:center">
<p>No se pudo comprobar tu acceso.</p><a href="/plataforma" style="color:#fbbf24;padding:12px">Probar de nuevo</a></body></html>`

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (
    PUBLIC_ROUTES.some(r => pathname === r) ||
    PUBLIC_API_PREFIXES.some(p => pathname.startsWith(p))
  ) {
    return NextResponse.next()
  }

  // API routes with a Bearer token bypass the cookie session check here.
  // The route handler's requireMembership() validates the JWT via
  // supabase.auth.getUser() — this is not a security bypass.
  if (pathname.startsWith('/api/') &&
      request.headers.get('authorization')?.startsWith('Bearer ')) {
    return NextResponse.next()
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    },
  )

  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    // API routes return JSON errors; page routes redirect to login
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  // Solo la cuenta administradora carga la pantalla. Si no se puede comprobar, no entra y se
  // dice: mandarla a /role-select le mostraría que no tiene locales.
  // Los datos los protege la base, que además exige la doble verificación.
  if (pathname === '/plataforma' || pathname.startsWith('/plataforma/')) {
    const allowed = await isPlatformAccount(user.id).catch((err: unknown) => {
      console.error('[proxy]', err instanceof Error ? err.message : err)
      return null
    })
    if (allowed === null) {
      return new NextResponse(PLATFORM_UNAVAILABLE, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
    }
    if (!allowed) return NextResponse.redirect(new URL('/role-select', request.url))
  }

  if (pathname.startsWith('/dashboard/')) {
    const allowedRoles = rolesForPath(pathname)
    const locationId   = request.cookies.get('faro_location')?.value

    // The active location decides which membership applies. The format check is
    // not cosmetic: a malformed id would make the query below fail, and that
    // must never be confused with a transient DB error.
    if (!locationId || !UUID_RE.test(locationId)) {
      return NextResponse.redirect(new URL('/role-select', request.url))
    }

    // The role comes from the DB, for this user in this location. Service role
    // keeps the check independent of RLS on memberships. user.id is always from
    // supabase.auth.getUser() above — never from a cookie.
    const { data: mems, error: memErr } = await createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
      .from('memberships')
      .select('role')
      .eq('user_id', user.id)
      .eq('location_id', locationId)
      .eq('is_active', true)
      .limit(1)

    if (memErr) {
      // Transient DB error: same behavior as before — don't lock a user out of
      // navigation if the role hint fits the path. requireMembership() in the
      // API handlers is the real gate. This is the only use of faro_role here.
      const roleHint = request.cookies.get('faro_role')?.value
      if (!allowedRoles.includes(roleHint as Role)) {
        return NextResponse.redirect(new URL('/role-select', request.url))
      }
      return supabaseResponse
    }

    const role = mems?.[0]?.role as Role | undefined

    if (!role) {
      // No active membership in that location — clear the selection + redirect
      const res = NextResponse.redirect(new URL('/role-select', request.url))
      res.cookies.set('faro_role', '', { maxAge: 0, path: '/' })
      res.cookies.set('faro_location', '', { maxAge: 0, path: '/' })
      return res
    }

    if (!allowedRoles.includes(role)) {
      return NextResponse.redirect(new URL('/role-select', request.url))
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
