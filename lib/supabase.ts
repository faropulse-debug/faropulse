import { createBrowserClient } from '@supabase/ssr'
import { processLock } from '@supabase/auth-js'
import { env } from '@/lib/env'

let _client: ReturnType<typeof createBrowserClient> | null = null
let _arrivedWithCode = false

const urlHasCode = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('code')

/** ¿La página se abrió con un enlace del correo, y salió bien? Al crearse, el cliente cambia el
 *  código por una sesión y lo saca de la dirección, así que se anota antes. */
export const openedFromLink = () => _arrivedWithCode && !urlHasCode()

export function getSupabase() {
  if (!_client) {
    _arrivedWithCode = urlHasCode()
    _client = createBrowserClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { lock: processLock },
    })
  }
  return _client
}
