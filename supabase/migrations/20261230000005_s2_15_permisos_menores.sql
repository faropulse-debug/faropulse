-- S2-15: permisos mínimos sobre objetos que usa solo el servidor. Idempotente.

-- Resumen diario de ventas: ninguna pantalla lo consulta.
REVOKE ALL ON public.daily_sales_summary FROM PUBLIC, anon, authenticated;

-- La carga la llama el servidor con service_role.
REVOKE ALL ON FUNCTION public.commit_upload(text, uuid, text, text[], jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_upload(text, uuid, text, text[], jsonb) TO service_role;

-- La dispara el alta en auth.users, que hace supabase_auth_admin.
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO supabase_auth_admin, service_role;

-- Configuración del punto de venta: la lectura no cambia, se escribe desde el servidor.
DROP POLICY IF EXISTS location_pos_config_insert ON public.location_pos_config;
DROP POLICY IF EXISTS location_pos_config_delete ON public.location_pos_config;
REVOKE INSERT, DELETE ON TABLE public.location_pos_config FROM authenticated;

-- Perfil: cada usuario edita su nombre, en su fila.
REVOKE UPDATE ON TABLE public.profiles FROM anon, authenticated;
GRANT UPDATE (full_name) ON TABLE public.profiles TO authenticated;
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

NOTIFY pgrst, 'reload schema';
