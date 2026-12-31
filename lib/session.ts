import { getSupabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'

const SIGN_OUT_TIMEOUT_MS = 5_000
/** Las cookies en las que @supabase/ssr guarda la sesión, partidas o no. */
const SESSION_COOKIE = /^sb-.+-auth-token(\.\d+|-code-verifier(\.\d+)?)?$/

function clearSessionCookies() {
  for (const cookie of document.cookie.split('; ')) {
    const name = cookie.split('=')[0]
    if (SESSION_COOKIE.test(name)) document.cookie = `${name}=; path=/; max-age=0`
  }
}

/**
 * Cierra la sesión en este navegador, conteste o no el servidor. Supabase conserva la sesión
 * local si no pudo avisarle al servidor: en ese caso se borra acá.
 */
export async function closeSession(): Promise<void> {
  const { auth } = getSupabase()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), SIGN_OUT_TIMEOUT_MS) })
  const result = await Promise.race([
    auth.signOut().catch((error: unknown) => ({ error })),
    timeout,
  ])
  clearTimeout(timer)
  if (result !== 'timeout' && !result?.error) return

  logger.warn('[closeSession] el servidor no confirmó el cierre; se borra la sesión local')
  clearSessionCookies()
  if (result === 'timeout') {
    // Lo que quedó esperando podría volver a guardar la sesión: recargar lo corta.
    window.location.replace('/login')
    return
  }
  // Ya sin sesión guardada no usa la red: avisa a la app y a las otras pestañas.
  await auth.signOut({ scope: 'local' }).catch(() => {})
}
