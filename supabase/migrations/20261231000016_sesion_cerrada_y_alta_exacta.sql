-- Dos garantías para los accesos nuevos. Idempotente.

-- 1. Una sesión cerrada deja de servir en el momento. Sin esto, su permiso seguía valiendo hasta
--    vencer. PostgREST la llama una vez al empezar cada pedido, así cubre todas las tablas y funciones.
CREATE OR REPLACE FUNCTION public.check_open_session()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_session text := NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
BEGIN
  -- La clave pública y la del servidor no tienen sesión.
  IF v_session IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = v_session::uuid) THEN
    RAISE EXCEPTION 'La sesión se cerró' USING ERRCODE = 'PT401';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.check_open_session() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_open_session() TO anon, authenticated, service_role;
ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.check_open_session';

-- 2. Aceptar da todos los accesos anunciados, o ninguno: la propia escritura respeta un acceso
--    activo, aunque haya aparecido recién. FR409 trae un texto para mostrar.
CREATE OR REPLACE FUNCTION public.accept_invitation(p_token text, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  inv invitations;
  v_given uuid[];
  v_busy text;
BEGIN
  SELECT * INTO inv FROM invitations WHERE token_hash = invitation_token_hash(p_token) FOR UPDATE;
  IF NOT FOUND OR inv.accepted_at IS NOT NULL OR inv.expires_at <= now() OR NOT invitation_still_backed(inv.id) THEN
    RAISE EXCEPTION 'Este enlace ya no sirve.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id AND lower(email) = inv.email) THEN
    RAISE EXCEPTION 'La cuenta no es la de la invitación' USING ERRCODE = '42501';
  END IF;

  WITH dados AS (
    INSERT INTO memberships (user_id, org_id, location_id, role, is_active)
    SELECT p_user_id, l.org_id, l.id, il.role, true
    FROM invitation_locations il JOIN locations l ON l.id = il.location_id
    WHERE il.invitation_id = inv.id
    ON CONFLICT (user_id, location_id) DO UPDATE SET role = EXCLUDED.role, org_id = EXCLUDED.org_id, is_active = true
    WHERE memberships.is_active IS NOT TRUE
    RETURNING location_id
  ) SELECT array_agg(location_id) INTO v_given FROM dados;

  SELECT string_agg(l.name, ', ' ORDER BY l.name) INTO v_busy
  FROM invitation_locations il JOIN locations l ON l.id = il.location_id
  WHERE il.invitation_id = inv.id AND l.id <> ALL (COALESCE(v_given, '{}'));
  IF v_busy IS NOT NULL THEN
    RAISE EXCEPTION 'Ya tenés acceso a: %. Pedile a quien te invitó que haga el cambio.', v_busy USING ERRCODE = 'FR409';
  END IF;

  UPDATE profiles SET full_name = inv.full_name WHERE id = p_user_id AND COALESCE(btrim(full_name), '') = '';
  UPDATE invitations SET accepted_at = now(), accepted_by = p_user_id WHERE id = inv.id;
END;
$function$;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
