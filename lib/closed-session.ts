import { parseCookieHeader } from '@supabase/ssr'

/**
 * Una sesión cerrada en este navegador no vuelve, aunque una respuesta que estaba en camino
 * (de otra pestaña o del servidor) la escriba de nuevo en las cookies. Su id no cambia al
 * renovarse, así que alcanza con recordarlo: todo el que lee la sesión pasa por acá.
 */
interface Cookie { name: string; value: string }

export const CLOSED_SESSION_COOKIE = 'faro_sesion_cerrada'
/** Cuántas se recuerdan: una respuesta en camino no sobrevive a tantos ingresos y cierres. */
const REMEMBERED = 20
/** Donde @supabase/ssr guarda la sesión: entera, o partida en .0, .1… */
const SESSION_COOKIE = /^(sb-.+-auth-token)(?:\.(\d+))?$/

const decode = (base64url: string) => atob(base64url.replace(/-/g, '+').replace(/_/g, '/'))

/** Las cookies del navegador. */
export const readCookies = (): Cookie[] =>
  parseCookieHeader(document.cookie).map(({ name, value }) => ({ name, value: value ?? '' }))

/** El id de la sesión de un token de acceso, o null si no se puede leer. */
export function sessionIdOf(accessToken: string | undefined): string | null {
  try {
    return JSON.parse(decode(accessToken!.split('.')[1])).session_id ?? null
  } catch {
    return null
  }
}

/** Las sesiones guardadas: el nombre de su cookie y su id. */
export function storedSessions(cookies: readonly Cookie[]): { key: string; id: string | null }[] {
  const parts = cookies.flatMap(({ name, value }) => {
    const match = name.match(SESSION_COOKIE)
    return match ? [{ key: match[1], index: match[2] === undefined ? -1 : Number(match[2]), value }] : []
  })
  return [...new Set(parts.map(p => p.key))].map(key => {
    const own = parts.filter(p => p.key === key).sort((a, b) => a.index - b.index)
    const raw = own[0].index === -1 ? own[0].value : own.map(p => p.value).join('')
    try {
      const session = JSON.parse(raw.startsWith('base64-') ? decode(raw.slice(7)) : raw)
      return { key, id: sessionIdOf(session.access_token) }
    } catch {
      return { key, id: null }
    }
  })
}

const closedIds = (cookies: readonly Cookie[]) =>
  cookies.find(c => c.name === CLOSED_SESSION_COOKIE)?.value.split('.').filter(Boolean) ?? []

/** El valor de la cookie con una sesión cerrada más, sin olvidar las anteriores. */
export const rememberClosed = (cookies: readonly Cookie[], id: string) =>
  [...closedIds(cookies).filter(other => other !== id), id].slice(-REMEMBERED).join('.')

export function isClosedSession(cookies: readonly Cookie[], accessToken: string): boolean {
  const id = sessionIdOf(accessToken)
  return id !== null && closedIds(cookies).includes(id)
}

/** Las cookies sin una sesión que ya se cerró. */
export function withoutClosedSession<T extends Cookie>(cookies: T[]): T[] {
  const closed = closedIds(cookies)
  if (closed.length === 0) return cookies
  const gone = storedSessions(cookies).filter(s => s.id && closed.includes(s.id)).map(s => s.key)
  return gone.length === 0 ? cookies : cookies.filter(c => !gone.includes(c.name.match(SESSION_COOKIE)?.[1] ?? ''))
}
