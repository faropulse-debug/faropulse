import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'

/**
 * Sesión del administrador de plataforma, aparte de la del resto de la app.
 *
 * Vive solo en la memoria de esta pestaña: sin cookies, sin localStorage y sin avisar a otras.
 * Cada ingreso crea un cliente nuevo y al salir se descarta, así que una respuesta que llegue
 * tarde no tiene dónde guardar nada ni puede tocar la sesión de otra cuenta. Lo que esa sesión
 * puede ver lo decide la base, que exige la doble verificación (is_platform_admin()).
 */
export function createPlatformClient() {
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, detectSessionInUrl: false, storageKey: 'faro-plataforma' },
  })
}

export type PlatformClient = ReturnType<typeof createPlatformClient>
