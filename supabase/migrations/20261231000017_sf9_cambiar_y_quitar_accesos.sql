-- SF-9: cambiar el rol o quitar el acceso, con registro de quién lo hizo. Idempotente.
--
-- El efecto es inmediato: los permisos se leen de memberships en cada pedido. Al equipo lo maneja
-- el dueño; a otro dueño, solo el administrador, y nunca se puede quitar al último de un local.

CREATE TABLE IF NOT EXISTS public.membership_changes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  -- Sin referencia a las cuentas: el registro queda aunque la cuenta se borre.
  user_id     uuid NOT NULL,
  changed_by  uuid,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  old_role    text,
  new_role    text
);
CREATE INDEX IF NOT EXISTS membership_changes_location_idx ON public.membership_changes (location_id, changed_at DESC);
ALTER TABLE public.membership_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.membership_changes FROM PUBLIC, anon, authenticated;

-- Anota todo cambio, venga de donde venga. Rol vacío: sin acceso.
CREATE OR REPLACE FUNCTION public.log_membership_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_old text;
  v_new text;
  v_row memberships;
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.is_active THEN v_old := OLD.role; END IF;
  IF TG_OP <> 'DELETE' AND NEW.is_active THEN v_new := NEW.role; END IF;
  IF TG_OP = 'DELETE' THEN v_row := OLD; ELSE v_row := NEW; END IF;
  IF v_old IS DISTINCT FROM v_new THEN
    -- Si se está borrando el local entero, no hay dónde anotar.
    INSERT INTO membership_changes (location_id, user_id, changed_by, old_role, new_role)
    SELECT l.id, v_row.user_id, COALESCE(auth.uid(), NULLIF(current_setting('faro.actor', true), '')::uuid), v_old, v_new
    FROM locations l WHERE l.id = v_row.location_id;
  END IF;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_log_membership_change ON public.memberships;
CREATE TRIGGER trg_log_membership_change AFTER INSERT OR UPDATE OR DELETE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public.log_membership_change();

-- Quita el acceso a un local, y ese local de las invitaciones que la persona tenga sin usar: si no,
-- con un enlace viejo volvería a entrar. Lo demás que diga la invitación queda como estaba. Las de
-- dueño son del administrador: solo las toca su propia baja.
--
-- Primero las invitaciones y después el acceso, en el mismo orden que accept_invitation: así, si
-- las dos cosas pasan a la vez, una espera a la otra.
CREATE OR REPLACE FUNCTION public.membership_deactivate(p_location_id uuid, p_user_id uuid, p_owner_invitations boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_invitation uuid;
BEGIN
  FOR v_invitation IN
    SELECT i.id FROM invitations i
    WHERE i.accepted_at IS NULL AND i.email = (SELECT lower(email) FROM auth.users WHERE id = p_user_id)
      AND EXISTS (SELECT 1 FROM invitation_locations il WHERE il.invitation_id = i.id AND il.location_id = p_location_id
                  AND (p_owner_invitations OR il.role <> 'owner'))
    ORDER BY i.id FOR UPDATE
  LOOP
    IF EXISTS (SELECT 1 FROM invitation_locations WHERE invitation_id = v_invitation AND location_id <> p_location_id) THEN
      DELETE FROM invitation_locations WHERE invitation_id = v_invitation AND location_id = p_location_id;
    ELSE
      UPDATE invitations SET expires_at = LEAST(expires_at, now()) WHERE id = v_invitation;
    END IF;
  END LOOP;
  UPDATE memberships SET is_active = false WHERE location_id = p_location_id AND user_id = p_user_id;
END;
$function$;

-- El candado de un local: los cambios de acceso se hacen de a uno.
CREATE OR REPLACE FUNCTION public.membership_lock(p_location_id uuid)
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  SELECT pg_advisory_xact_lock(hashtextextended('accesos:' || p_location_id, 0));
$function$;

-- ─── El dueño, con su equipo ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.team_set_role(p_location_id uuid, p_user_id uuid, p_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM membership_lock(p_location_id);
  IF NOT is_location_owner(p_location_id) OR p_role IS NULL OR p_role NOT IN ('manager', 'encargado', 'staff') THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  UPDATE memberships SET role = p_role
  WHERE location_id = p_location_id AND user_id = p_user_id AND is_active AND role <> 'owner';
  IF NOT FOUND THEN RAISE EXCEPTION 'Esa persona ya no tiene un acceso que puedas cambiar.'; END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.team_remove(p_location_id uuid, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM membership_lock(p_location_id);
  IF NOT is_location_owner(p_location_id) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM memberships WHERE location_id = p_location_id AND user_id = p_user_id AND is_active AND role <> 'owner') THEN
    RAISE EXCEPTION 'Esa persona ya no tiene un acceso que puedas quitar.';
  END IF;
  PERFORM membership_deactivate(p_location_id, p_user_id, false);
END;
$function$;

-- Los últimos cambios de los locales de los que quien llama es dueño, en el cliente del local activo.
CREATE OR REPLACE FUNCTION public.team_changes(p_location_id uuid)
 RETURNS TABLE(id bigint, fecha timestamptz, persona text, local text, antes text, ahora text, quien text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_location_owner(p_location_id) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.id, c.changed_at, COALESCE(NULLIF(btrim(pp.full_name), ''), pp.email, 'Cuenta borrada'), l.name, c.old_role, c.new_role,
    CASE WHEN c.changed_by IS NULL OR EXISTS (SELECT 1 FROM platform_admins a WHERE a.user_id = c.changed_by) THEN 'FaroPulse'
         ELSE COALESCE(NULLIF(btrim(pq.full_name), ''), pq.email, 'Cuenta borrada') END
  FROM membership_changes c JOIN locations l ON l.id = c.location_id
  LEFT JOIN profiles pp ON pp.id = c.user_id LEFT JOIN profiles pq ON pq.id = c.changed_by
  WHERE l.org_id = (SELECT x.org_id FROM locations x WHERE x.id = p_location_id) AND is_location_owner(l.id)
  ORDER BY c.changed_at DESC, c.id DESC LIMIT 20;
END;
$function$;

-- ─── El administrador, con los dueños ────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.platform_owners()
 RETURNS TABLE(org_id uuid, location_id uuid, user_id uuid, nombre text, correo text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT l.org_id, l.id, m.user_id, COALESCE(NULLIF(btrim(p.full_name), ''), u.email::text), u.email::text
  FROM memberships m JOIN locations l ON l.id = m.location_id JOIN auth.users u ON u.id = m.user_id LEFT JOIN profiles p ON p.id = m.user_id
  WHERE m.role = 'owner' AND m.is_active ORDER BY 4, 5;
END;
$function$;

-- Devuelve el código del enlace, por única vez.
CREATE OR REPLACE FUNCTION public.platform_invite_owner(p_org_id uuid, p_locations uuid[], p_name text, p_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_name  text := btrim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
  v_email text;
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_locations uuid[];
  v_busy text;
  v_owner boolean;
  v_invitation uuid;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(DISTINCT l) INTO v_locations FROM unnest(p_locations) l;
  IF v_locations IS NULL THEN RAISE EXCEPTION 'Elegí al menos un local.'; END IF;
  IF (SELECT count(*) FROM locations WHERE id = ANY (v_locations) AND org_id = p_org_id) < cardinality(v_locations) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF length(v_name) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Escribí el nombre, de hasta 100 letras.'; END IF;
  v_email := team_check_email(p_email);
  IF EXISTS (SELECT 1 FROM platform_admins a JOIN auth.users u ON u.id = a.user_id WHERE lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'Ese correo es de una cuenta de administración. Usá otro.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('invitar:' || p_org_id || v_email, 0));
  SELECT string_agg(l.name, ', ' ORDER BY l.name), bool_and(m.role = 'owner') INTO v_busy, v_owner
  FROM memberships m JOIN auth.users u ON u.id = m.user_id JOIN locations l ON l.id = m.location_id
  WHERE lower(u.email) = v_email AND m.is_active AND m.location_id = ANY (v_locations);
  IF v_busy IS NOT NULL AND v_owner THEN RAISE EXCEPTION 'Esa persona ya es dueña de: %.', v_busy; END IF;
  IF v_busy IS NOT NULL THEN
    RAISE EXCEPTION 'Esa persona ya tiene acceso a: %. Para que sea dueña, primero hay que quitarle ese acceso.', v_busy;
  END IF;
  IF EXISTS (SELECT 1 FROM invitations i JOIN invitation_locations il ON il.invitation_id = i.id
             WHERE i.email = v_email AND i.accepted_at IS NULL AND i.expires_at > now() AND il.location_id = ANY (v_locations)) THEN
    RAISE EXCEPTION 'Esa persona ya tiene una invitación pendiente.';
  END IF;

  INSERT INTO invitations (org_id, email, full_name, token_hash, created_by, expires_at)
  VALUES (p_org_id, v_email, v_name, invitation_token_hash(v_token), auth.uid(), now() + interval '7 days')
  RETURNING id INTO v_invitation;
  INSERT INTO invitation_locations (invitation_id, location_id, role) SELECT v_invitation, l, 'owner' FROM unnest(v_locations) l;
  RETURN v_token;
END;
$function$;

-- Los dueños que todavía no aceptaron, ahora con sus locales: la misma persona puede tener dos.
DROP FUNCTION IF EXISTS public.platform_pending_owners();
CREATE FUNCTION public.platform_pending_owners()
 RETURNS TABLE(invitation_id uuid, org_id uuid, nombre text, correo text, vence timestamptz, locales text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT i.id, i.org_id, i.full_name, i.email, i.expires_at, string_agg(l.name, ', ' ORDER BY l.name)
  FROM invitations i JOIN invitation_locations il ON il.invitation_id = i.id AND il.role = 'owner' JOIN locations l ON l.id = il.location_id
  WHERE i.accepted_at IS NULL GROUP BY i.id ORDER BY i.created_at;
END;
$function$;

-- Igual que antes, y además queda a nombre de quien genera el enlace: es lo que dice el registro.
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
  SET token_hash = invitation_token_hash(v_token), email = v_email, created_by = auth.uid(), expires_at = now() + interval '7 days'
  WHERE i.id = p_invitation_id AND i.accepted_at IS NULL
    AND EXISTS (SELECT 1 FROM invitation_locations l WHERE l.invitation_id = i.id AND l.role = 'owner');
  IF NOT FOUND THEN RAISE EXCEPTION 'Esa invitación ya se usó.'; END IF;
  RETURN v_token;
END;
$function$;

CREATE OR REPLACE FUNCTION public.platform_cancel_owner_invitation(p_invitation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  DELETE FROM invitations i WHERE i.id = p_invitation_id AND i.accepted_at IS NULL
    AND EXISTS (SELECT 1 FROM invitation_locations il WHERE il.invitation_id = i.id AND il.role = 'owner');
  IF NOT FOUND THEN RAISE EXCEPTION 'Esa invitación ya no está pendiente.'; END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.platform_remove_owner(p_location_id uuid, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  -- Con el candado, dos bajas a la vez no dejan el local sin dueño.
  PERFORM membership_lock(p_location_id);
  IF NOT EXISTS (SELECT 1 FROM memberships WHERE location_id = p_location_id AND user_id = p_user_id AND is_active AND role = 'owner') THEN
    RAISE EXCEPTION 'Esa persona ya no es dueña de ese local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM memberships WHERE location_id = p_location_id AND user_id <> p_user_id AND is_active AND role = 'owner') THEN
    RAISE EXCEPTION 'Es la única persona dueña de ese local. Sumá otra antes de quitarla.';
  END IF;
  PERFORM membership_deactivate(p_location_id, p_user_id, true);
END;
$function$;

-- ─── Al aceptar, el registro dice quién invitó ───────────────────────────────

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
  -- La hora de este instante, no la del comienzo: pudo esperar a que terminara una baja.
  IF NOT FOUND OR inv.accepted_at IS NOT NULL OR inv.expires_at <= clock_timestamp() OR NOT invitation_still_backed(inv.id) THEN
    RAISE EXCEPTION 'Este enlace ya no sirve.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id AND lower(email) = inv.email) THEN
    RAISE EXCEPTION 'La cuenta no es la de la invitación' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('faro.actor', COALESCE(inv.created_by::text, ''), true);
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

REVOKE ALL ON FUNCTION public.log_membership_change(), public.membership_deactivate(uuid, uuid, boolean), public.membership_lock(uuid),
  public.accept_invitation(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.team_set_role(uuid, uuid, text), public.team_remove(uuid, uuid), public.team_changes(uuid),
  public.platform_owners(), public.platform_pending_owners(), public.platform_invite_owner(uuid, uuid[], text, text), public.platform_cancel_owner_invitation(uuid),
  public.platform_remove_owner(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.membership_deactivate(uuid, uuid, boolean), public.membership_lock(uuid), public.accept_invitation(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.team_set_role(uuid, uuid, text), public.team_remove(uuid, uuid), public.team_changes(uuid),
  public.platform_owners(), public.platform_pending_owners(), public.platform_invite_owner(uuid, uuid[], text, text), public.platform_cancel_owner_invitation(uuid),
  public.platform_remove_owner(uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
