import { createBrowserClient, parseCookieHeader, serializeCookieHeader, type CookieOptions } from '@supabase/ssr'
import { processLock } from '@supabase/auth-js'
import { env } from '@/lib/env'
import { withoutClosedSession } from '@/lib/closed-session'

let _client: ReturnType<typeof createBrowserClient> | null = null

export const readCookies = () =>
  parseCookieHeader(document.cookie).map(({ name, value }) => ({ name, value: value ?? '' }))

/** Las cookies sin la sesión cerrada; si algo la volvió a escribir, la borra. */
function openCookies() {
  const all = readCookies()
  const open = withoutClosedSession(all)
  for (const { name } of all) if (!open.some(c => c.name === name)) document.cookie = `${name}=; path=/; max-age=0`
  return open
}

const browserCookies = {
  getAll: openCookies,
  setAll(cookies: { name: string; value: string; options: CookieOptions }[]) {
    for (const { name, value, options } of cookies) document.cookie = serializeCookieHeader(name, value, options)
    openCookies()
  },
}

export function getSupabase() {
  if (!_client) {
    _client = createBrowserClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { lock: processLock },
      // Al prerenderizar no hay cookies: ahí decide la librería.
      ...(typeof document === 'undefined' ? {} : { cookies: browserCookies }),
    })
  }
  return _client
}
