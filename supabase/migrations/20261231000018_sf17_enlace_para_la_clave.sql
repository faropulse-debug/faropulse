-- SF-17: un enlace de un solo uso para elegir otra clave. Idempotente.
--
-- Lo genera solo el administrador: el dueño no, porque esa persona puede tener acceso a otro cliente.
-- Igual que en las invitaciones, del enlace se guarda solo la huella. La tabla es también el registro.

CREATE TABLE IF NOT EXISTS public.password_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Sin referencia a las cuentas: el registro queda aunque la cuenta se borre.
  user_id    uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX IF NOT EXISTS password_links_user_idx ON public.password_links (user_id);
CREATE INDEX IF NOT EXISTS password_links_created_idx ON public.password_links (created_at DESC);
ALTER TABLE public.password_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.password_links FROM PUBLIC, anon, authenticated;

-- ─── Lo que hace el administrador ────────────────────────────────────────────

-- Devuelve el código del enlace, por única vez, y de quién es: nombre y locales, para confirmarlo.
CREATE OR REPLACE FUNCTION public.platform_create_password_link(p_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_user  uuid;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_user FROM auth.users WHERE lower(email) = v_email;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'No hay una cuenta con ese correo. Si todavía no aceptó su invitación, generá otro enlace de invitación.';
  END IF;
  IF EXISTS (SELECT 1 FROM platform_admins WHERE user_id = v_user) THEN
    RAISE EXCEPTION 'Ese correo es de una cuenta de administración: su clave no se cambia con un enlace.';
  END IF;

  -- Sirve solo el último: los anteriores vencen acá.
  PERFORM pg_advisory_xact_lock(hashtextextended('clave:' || v_user, 0));
  UPDATE password_links SET expires_at = LEAST(expires_at, now()) WHERE user_id = v_user AND used_at IS NULL;
  INSERT INTO password_links (user_id, token_hash, created_by, expires_at)
  VALUES (v_user, invitation_token_hash(v_token), auth.uid(), now() + interval '24 hours');

  RETURN jsonb_build_object('token', v_token, 'correo', v_email,
    'nombre', (SELECT COALESCE(NULLIF(btrim(full_name), ''), v_email) FROM profiles WHERE id = v_user),
    'locales', (SELECT COALESCE(string_agg(o.name || ': ' || l.name, ', ' ORDER BY o.name, l.name), '')
                FROM memberships m JOIN locations l ON l.id = m.location_id JOIN organizations o ON o.id = l.org_id
                WHERE m.user_id = v_user AND m.is_active));
END;
$function$;

-- El registro: los últimos enlaces, quién los generó y si se usaron.
CREATE OR REPLACE FUNCTION public.platform_password_links()
 RETURNS TABLE(id uuid, fecha timestamptz, persona text, correo text, quien text, estado text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT k.id, k.created_at, COALESCE(NULLIF(btrim(p.full_name), ''), u.email::text, 'Cuenta borrada'), u.email::text, a.email::text,
    CASE WHEN k.used_at IS NOT NULL THEN 'usado' WHEN k.expires_at <= now() THEN 'vencido' ELSE 'vigente' END
  FROM password_links k LEFT JOIN auth.users u ON u.id = k.user_id LEFT JOIN profiles p ON p.id = k.user_id LEFT JOIN auth.users a ON a.id = k.created_by
  ORDER BY k.created_at DESC LIMIT 20;
END;
$function$;

-- ─── Lo que hace el servidor con el enlace ───────────────────────────────────

-- Mirarlo no lo gasta: WhatsApp abre los enlaces para armar la vista previa.
CREATE OR REPLACE FUNCTION public.password_link_info(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN k.used_at IS NOT NULL THEN jsonb_build_object('estado', 'usada')
    WHEN k.expires_at <= now() OR u.id IS NULL OR EXISTS (SELECT 1 FROM platform_admins a WHERE a.user_id = k.user_id)
      THEN jsonb_build_object('estado', 'vencida')
    ELSE jsonb_build_object('estado', 'vigente', 'correo', lower(u.email),
      'nombre', (SELECT COALESCE(btrim(full_name), '') FROM profiles WHERE id = k.user_id))
  END
  FROM password_links k LEFT JOIN auth.users u ON u.id = k.user_id
  WHERE k.token_hash = invitation_token_hash(p_token);
$function$;

CREATE OR REPLACE FUNCTION public.end_user_sessions(p_user_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
$function$;

-- Gasta el enlace y cierra las sesiones abiertas, juntos, antes de cambiar la clave. Dos intentos a
-- la vez: el segundo espera y falla. Devuelve la cuenta.
CREATE OR REPLACE FUNCTION public.use_password_link(p_token text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid;
BEGIN
  UPDATE password_links k SET used_at = clock_timestamp()
  WHERE k.token_hash = invitation_token_hash(p_token) AND k.used_at IS NULL AND k.expires_at > clock_timestamp()
    AND NOT EXISTS (SELECT 1 FROM platform_admins a WHERE a.user_id = k.user_id)
  RETURNING k.user_id INTO v_user;
  IF v_user IS NULL THEN RAISE EXCEPTION 'Este enlace ya no sirve.'; END IF;
  PERFORM end_user_sessions(v_user);
  RETURN v_user;
END;
$function$;

-- La clave no se llegó a cambiar: el enlace vuelve a servir, hasta su mismo vencimiento.
CREATE OR REPLACE FUNCTION public.release_password_link(p_token text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  UPDATE password_links SET used_at = NULL WHERE token_hash = invitation_token_hash(p_token);
$function$;

REVOKE ALL ON FUNCTION public.platform_create_password_link(text), public.platform_password_links() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_create_password_link(text), public.platform_password_links() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.password_link_info(text), public.end_user_sessions(uuid), public.use_password_link(text),
  public.release_password_link(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.password_link_info(text), public.end_user_sessions(uuid), public.use_password_link(text),
  public.release_password_link(text) TO service_role;

NOTIFY pgrst, 'reload schema';
