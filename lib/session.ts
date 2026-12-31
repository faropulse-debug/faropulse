import { getSupabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { reloadAt } from '@/lib/navigate'

const SIGN_OUT_TIMEOUT_MS = 5_000
/** Donde @supabase/ssr guarda la sesión: entera, o partida en .0, .1… */
const SESSION_COOKIE = /^sb-.+-auth-token(\.\d+)?$/

function clearSession() {
  for (const cookie of document.cookie.split('; ')) {
    const name = cookie.split('=')[0]
    if (SESSION_COOKIE.test(name)) document.cookie = `${name}=; path=/; max-age=0`
  }
}

/**
 * Cierra la sesión en este navegador, conteste o no el servidor, y recarga en el ingreso.
 * La recarga corta lo que la página tuviera en curso; por eso se borra también al salir.
 */
export async function closeSession(destination = '/login'): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<{ error: unknown }>(resolve => {
    timer = setTimeout(() => resolve({ error: 'sin respuesta' }), SIGN_OUT_TIMEOUT_MS)
  })
  const { error } = await Promise.race([
    getSupabase().auth.signOut().catch((error: unknown) => ({ error })),
    timeout,
  ])
  clearTimeout(timer)
  if (error) logger.warn('[closeSession] el servidor no confirmó el cierre; se borra la sesión de este navegador')

  clearSession()
  window.addEventListener('pagehide', clearSession, { once: true })
  reloadAt(destination)
}
