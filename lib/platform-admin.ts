import { createClient } from '@supabase/supabase-js'

/**
 * ¿La cuenta es de administrador de plataforma? Solo para el servidor.
 *
 * Dice a qué pantalla va, no qué puede hacer: los datos los entrega la base, y solo con la
 * doble verificación hecha (is_platform_admin()). Lanza si no se pudo consultar.
 */
export async function isPlatformAccount(userId: string): Promise<boolean> {
  const { data, error } = await createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .maybeSingle()
  if (error) throw new Error('platform_admins: ' + error.code)
  return data !== null
}
