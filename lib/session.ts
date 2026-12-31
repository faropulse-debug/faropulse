import { getSupabase } from '@/lib/supabase'
import { CLOSED_SESSION_COOKIE, readCookies, rememberClosed, storedSessions } from '@/lib/closed-session'
import { logger } from '@/lib/logger'

const SIGN_OUT_TIMEOUT_MS = 5_000
const ONE_YEAR_S = 31_536_000

/** Borra la sesión de este navegador y recuerda que se cerró (ver lib/closed-session.ts). */
function forget(sessions: ReturnType<typeof storedSessions>) {
  for (const { id } of sessions) {
    if (!id) continue
    const secure = window.location.protocol === 'https:' ? '; secure' : ''
    document.cookie = `${CLOSED_SESSION_COOKIE}=${rememberClosed(readCookies(), id)}; path=/; max-age=${ONE_YEAR_S}; samesite=lax${secure}`
  }
  for (const { name } of readCookies()) {
    if (sessions.some(s => name.startsWith(s.key))) document.cookie = `${name}=; path=/; max-age=0`
  }
}

/**
 * Cierra la sesión en este navegador, conteste o no el servidor. Supabase conserva la sesión
 * local si no pudo avisarle al servidor: en ese caso se borra acá.
 */
export async function closeSession(): Promise<void> {
  const { auth } = getSupabase()
  const sessions = storedSessions(readCookies())
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), SIGN_OUT_TIMEOUT_MS) })
  const result = await Promise.race([
    auth.signOut().catch((error: unknown) => ({ error })),
    timeout,
  ])
  clearTimeout(timer)
  forget(sessions)
  if (result !== 'timeout' && !result?.error) return

  logger.warn('[closeSession] el servidor no confirmó el cierre; se borra la sesión local')
  if (result === 'timeout') {
    // El cliente sigue ocupado: se les avisa a las otras pestañas por su mismo canal y se recarga.
    if (typeof BroadcastChannel !== 'undefined') {
      for (const { key } of sessions) {
        const channel = new BroadcastChannel(key)
        channel.postMessage({ event: 'SIGNED_OUT', session: null })
        channel.close()
      }
    }
    window.location.replace('/login')
    return
  }
  // Ya sin sesión guardada no usa la red: avisa a la app y a las otras pestañas.
  await auth.signOut({ scope: 'local' }).catch(() => {})
}
