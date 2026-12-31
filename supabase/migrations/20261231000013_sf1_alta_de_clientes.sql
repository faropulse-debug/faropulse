-- SF-1: alta de un cliente con sus locales y la invitación de su dueño. Idempotente.
--
-- Todo o nada: es una sola función. La persona invitada elige su clave al abrir el enlace, así
-- nadie más la conoce. Del enlace se guarda solo la huella: quien lea esta tabla no puede usarlo.

CREATE TABLE IF NOT EXISTS public.invitations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email       text NOT NULL,
  full_name   text NOT NULL,
  token_hash  text NOT NULL UNIQUE,
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT invitations_email_check CHECK (email = lower(email) AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
);
CREATE INDEX IF NOT EXISTS invitations_org_idx ON public.invitations (org_id);

CREATE TABLE IF NOT EXISTS public.invitation_locations (
  invitation_id uuid NOT NULL REFERENCES public.invitations(id) ON DELETE CASCADE,
  location_id   uuid NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  role          text NOT NULL,
  PRIMARY KEY (invitation_id, location_id),
  CONSTRAINT invitation_locations_role_check CHECK (role IN ('owner', 'manager', 'encargado', 'staff'))
);
CREATE INDEX IF NOT EXISTS invitation_locations_location_idx ON public.invitation_locations (location_id);

ALTER TABLE public.invitations          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitation_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.invitations, public.invitation_locations FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.invitation_token_hash(p_token text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$function$;

-- ─── Lo que hace el administrador ────────────────────────────────────────────
-- Los errores P0001 traen un texto pensado para mostrarlo tal cual.

-- Devuelve el código del enlace, por única vez.
CREATE OR REPLACE FUNCTION public.platform_create_client(
  p_client text, p_locations text[], p_owner_name text, p_owner_email text
)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_client text := btrim(regexp_replace(COALESCE(p_client, ''), '\s+', ' ', 'g'));
  v_name   text := btrim(regexp_replace(COALESCE(p_owner_name, ''), '\s+', ' ', 'g'));
  v_email  text := lower(btrim(COALESCE(p_owner_email, '')));
  v_token  text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_locations text[];
  v_org uuid;
  v_invitation uuid;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  SELECT array_agg(btrim(regexp_replace(COALESCE(l, ''), '\s+', ' ', 'g')) ORDER BY n)
    INTO v_locations FROM unnest(p_locations) WITH ORDINALITY AS u(l, n);
  IF length(v_client) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Escribí el nombre del cliente, de hasta 100 letras.'; END IF;
  IF COALESCE(cardinality(v_locations), 0) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Cargá entre 1 y 50 locales.'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_locations) l WHERE length(l) NOT BETWEEN 1 AND 100) THEN
    RAISE EXCEPTION 'Cada local necesita un nombre, de hasta 100 letras.';
  END IF;
  IF (SELECT count(DISTINCT lower(l)) FROM unnest(v_locations) l) < cardinality(v_locations) THEN
    RAISE EXCEPTION 'Hay dos locales con el mismo nombre.';
  END IF;
  IF length(v_name) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Escribí el nombre del dueño, de hasta 100 letras.'; END IF;
  IF length(v_email) > 254 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'Revisá el correo del dueño.'; END IF;
  IF EXISTS (SELECT 1 FROM platform_admins a JOIN auth.users u ON u.id = a.user_id WHERE lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'Ese correo es de una cuenta de administración. Usá otro.';
  END IF;

  -- Dos toques seguidos al botón no crean dos clientes.
  PERFORM pg_advisory_xact_lock(hashtextextended('cliente:' || lower(v_client), 0));
  IF EXISTS (SELECT 1 FROM organizations WHERE lower(btrim(name)) = lower(v_client)) THEN
    RAISE EXCEPTION 'Ya existe un cliente con ese nombre.';
  END IF;

  INSERT INTO organizations (name) VALUES (v_client) RETURNING id INTO v_org;
  INSERT INTO invitations (org_id, email, full_name, token_hash, created_by, expires_at)
  VALUES (v_org, v_email, v_name, invitation_token_hash(v_token), auth.uid(), now() + interval '7 days')
  RETURNING id INTO v_invitation;
  WITH nuevos AS (INSERT INTO locations (org_id, name) SELECT v_org, l FROM unnest(v_locations) l RETURNING id)
  INSERT INTO invitation_locations (invitation_id, location_id, role) SELECT v_invitation, id, 'owner' FROM nuevos;
  RETURN v_token;
END;
$function$;

-- Los dueños que todavía no aceptaron.
CREATE OR REPLACE FUNCTION public.platform_pending_owners()
 RETURNS TABLE(invitation_id uuid, org_id uuid, nombre text, correo text, vence timestamptz)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT i.id, i.org_id, i.full_name, i.email, i.expires_at FROM invitations i
  WHERE i.accepted_at IS NULL
    AND EXISTS (SELECT 1 FROM invitation_locations l WHERE l.invitation_id = i.id AND l.role = 'owner')
  ORDER BY i.created_at;
END;
$function$;

-- Enlace nuevo para un dueño que no aceptó, con el correo corregido si hace falta. El enlace
-- anterior deja de servir en el momento.
CREATE OR REPLACE FUNCTION public.platform_renew_owner_link(p_invitation_id uuid, p_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF length(v_email) > 254 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'Revisá el correo del dueño.'; END IF;
  IF EXISTS (SELECT 1 FROM platform_admins a JOIN auth.users u ON u.id = a.user_id WHERE lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'Ese correo es de una cuenta de administración. Usá otro.';
  END IF;

  UPDATE invitations i
  SET token_hash = invitation_token_hash(v_token), email = v_email, expires_at = now() + interval '7 days'
  WHERE i.id = p_invitation_id AND i.accepted_at IS NULL
    AND EXISTS (SELECT 1 FROM invitation_locations l WHERE l.invitation_id = i.id AND l.role = 'owner');
  IF NOT FOUND THEN RAISE EXCEPTION 'Esa invitación ya se usó.'; END IF;
  RETURN v_token;
END;
$function$;

-- ─── Lo que hace el servidor con el enlace ───────────────────────────────────

-- Mirar una invitación no la gasta: WhatsApp abre los enlaces para armar la vista previa.
CREATE OR REPLACE FUNCTION public.invitation_info(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN i.accepted_at IS NOT NULL THEN jsonb_build_object('estado', 'usada')
    WHEN i.expires_at <= now()     THEN jsonb_build_object('estado', 'vencida')
    ELSE jsonb_build_object(
      'estado', 'vigente', 'cliente', o.name, 'nombre', i.full_name, 'correo', i.email,
      'tiene_cuenta', EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = i.email),
      'locales', (SELECT jsonb_agg(jsonb_build_object('nombre', l.name, 'rol', il.role) ORDER BY l.name)
                  FROM invitation_locations il JOIN locations l ON l.id = il.location_id WHERE il.invitation_id = i.id))
  END
  FROM invitations i JOIN organizations o ON o.id = i.org_id
  WHERE i.token_hash = invitation_token_hash(p_token);
$function$;

-- Da el acceso y gasta el enlace, juntos. Dos intentos a la vez: el segundo espera y falla.
-- La cuenta tiene que ser la del correo invitado.
CREATE OR REPLACE FUNCTION public.accept_invitation(p_token text, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  inv invitations;
BEGIN
  SELECT * INTO inv FROM invitations WHERE token_hash = invitation_token_hash(p_token) FOR UPDATE;
  IF NOT FOUND OR inv.accepted_at IS NOT NULL OR inv.expires_at <= now() THEN
    RAISE EXCEPTION 'Este enlace ya no sirve.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id AND lower(email) = inv.email) THEN
    RAISE EXCEPTION 'La cuenta no es la de la invitación' USING ERRCODE = '42501';
  END IF;

  UPDATE profiles SET full_name = inv.full_name WHERE id = p_user_id AND COALESCE(btrim(full_name), '') = '';
  -- Un acceso que ya está activo no se cambia con una invitación.
  INSERT INTO memberships (user_id, org_id, location_id, role, is_active)
  SELECT p_user_id, l.org_id, l.id, il.role, true
  FROM invitation_locations il JOIN locations l ON l.id = il.location_id
  WHERE il.invitation_id = inv.id
  ON CONFLICT (user_id, location_id) DO UPDATE SET role = EXCLUDED.role, org_id = EXCLUDED.org_id, is_active = true
  WHERE memberships.is_active IS NOT TRUE;

  UPDATE invitations SET accepted_at = now(), accepted_by = p_user_id WHERE id = inv.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.invitation_token_hash(text)                        FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.platform_create_client(text, text[], text, text)   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_pending_owners()                          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_renew_owner_link(uuid, text)              FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.invitation_info(text)                              FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_invitation(text, uuid)                      FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invitation_token_hash(text)                      TO service_role;
GRANT EXECUTE ON FUNCTION public.platform_create_client(text, text[], text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_pending_owners()                        TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_renew_owner_link(uuid, text)            TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.invitation_info(text)                            TO service_role;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text, uuid)                    TO service_role;

NOTIFY pgrst, 'reload schema';
