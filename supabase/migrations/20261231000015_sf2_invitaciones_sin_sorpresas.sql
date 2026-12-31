-- SF-2: una invitación da exactamente lo que anuncia, o avisa. Idempotente.

-- Quien deja de ser dueño de un local pierde ahí mismo las invitaciones que hizo para ese local.
-- Quedan vencidas para siempre, aunque vuelva a ser dueño: otro dueño, o él, tiene que renovarlas.
CREATE OR REPLACE FUNCTION public.expire_invitations_of_former_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.role = 'owner' AND OLD.is_active AND NOT (
    TG_OP = 'UPDATE' AND NEW.role = 'owner' AND NEW.is_active IS TRUE
    AND NEW.user_id = OLD.user_id AND NEW.location_id = OLD.location_id
  ) THEN
    UPDATE invitations i SET expires_at = LEAST(i.expires_at, now())
    WHERE i.created_by = OLD.user_id AND i.accepted_at IS NULL
      AND EXISTS (SELECT 1 FROM invitation_locations il WHERE il.invitation_id = i.id
                  AND il.location_id = OLD.location_id AND il.role <> 'owner');
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.expire_invitations_of_former_owner() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_expire_invitations_of_former_owner ON public.memberships;
CREATE TRIGGER trg_expire_invitations_of_former_owner AFTER UPDATE OR DELETE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public.expire_invitations_of_former_owner();

-- No dice si el correo es de una cuenta de administración: el dueño no tiene por qué saberlo.
-- Esa cuenta tampoco podría aceptar, porque no puede tener locales.
CREATE OR REPLACE FUNCTION public.team_check_email(p_email text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
BEGIN
  IF length(v_email) > 254 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'Revisá el correo.'; END IF;
  RETURN v_email;
END;
$function$;

-- Frena si ese correo ya tiene acceso, u otra invitación, en alguno de esos locales. Solo mira
-- locales de quien llama.
CREATE OR REPLACE FUNCTION public.team_check_free(p_email text, p_locations uuid[], p_except uuid DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_busy text;
BEGIN
  SELECT string_agg(l.name, ', ' ORDER BY l.name) INTO v_busy
  FROM memberships m JOIN auth.users u ON u.id = m.user_id JOIN locations l ON l.id = m.location_id
  WHERE lower(u.email) = p_email AND m.is_active AND m.location_id = ANY (p_locations);
  IF v_busy IS NOT NULL THEN RAISE EXCEPTION 'Esa persona ya tiene acceso a: %.', v_busy; END IF;

  SELECT string_agg(DISTINCT l.name, ', ') INTO v_busy
  FROM invitations i JOIN invitation_locations il ON il.invitation_id = i.id JOIN locations l ON l.id = il.location_id
  WHERE i.email = p_email AND i.id IS DISTINCT FROM p_except AND il.location_id = ANY (p_locations) AND team_manages_invitation(i.id);
  IF v_busy IS NOT NULL THEN
    RAISE EXCEPTION 'Esa persona ya tiene una invitación pendiente para: %. Generá otro enlace o cancelala.', v_busy;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.team_invite(p_name text, p_email text, p_access jsonb)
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
  v_roles     text[];
  v_orgs      uuid[];
  v_invitation uuid;
BEGIN
  IF jsonb_typeof(p_access) IS DISTINCT FROM 'array' OR jsonb_array_length(p_access) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Elegí al menos un local.';
  END IF;
  SELECT array_agg((a ->> 'local')::uuid), array_agg(a ->> 'rol') INTO v_locations, v_roles FROM jsonb_array_elements(p_access) a;
  IF EXISTS (SELECT 1 FROM unnest(v_locations) l WHERE l IS NULL OR NOT is_location_owner(l))
     OR EXISTS (SELECT 1 FROM unnest(v_roles) r WHERE r IS NULL OR r NOT IN ('manager', 'encargado', 'staff')) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(DISTINCT org_id) INTO v_orgs FROM locations WHERE id = ANY (v_locations);
  IF cardinality(v_orgs) <> 1 OR (SELECT count(DISTINCT l) FROM unnest(v_locations) l) < cardinality(v_locations) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF length(v_name) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Escribí el nombre, de hasta 100 letras.'; END IF;
  v_email := team_check_email(p_email);

  -- Dos toques seguidos al botón no crean dos invitaciones.
  PERFORM pg_advisory_xact_lock(hashtextextended('invitar:' || v_orgs[1] || v_email, 0));
  PERFORM team_check_free(v_email, v_locations);

  INSERT INTO invitations (org_id, email, full_name, token_hash, created_by, expires_at)
  VALUES (v_orgs[1], v_email, v_name, invitation_token_hash(v_token), auth.uid(), now() + interval '7 days')
  RETURNING id INTO v_invitation;
  INSERT INTO invitation_locations (invitation_id, location_id, role)
  SELECT v_invitation, l, r FROM unnest(v_locations, v_roles) AS u(l, r);
  RETURN v_token;
END;
$function$;

CREATE OR REPLACE FUNCTION public.team_renew_invitation(p_invitation_id uuid, p_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_email text;
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  IF NOT team_manages_invitation(p_invitation_id) THEN RAISE EXCEPTION 'Esa invitación ya no está pendiente.'; END IF;
  v_email := team_check_email(p_email);
  PERFORM team_check_free(v_email, (SELECT array_agg(location_id) FROM invitation_locations WHERE invitation_id = p_invitation_id), p_invitation_id);
  UPDATE invitations
  SET token_hash = invitation_token_hash(v_token), email = v_email, created_by = auth.uid(), expires_at = now() + interval '7 days'
  WHERE id = p_invitation_id AND accepted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esa invitación ya no está pendiente.'; END IF;
  RETURN v_token;
END;
$function$;

-- Si la persona ya tiene acceso a alguno de esos locales, no se acepta nada y se le dice: aceptar
-- a medias confirmaría un rol que no se dio. FR409 es ese aviso, con un texto para mostrar.
CREATE OR REPLACE FUNCTION public.accept_invitation(p_token text, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  inv invitations;
  v_busy text;
BEGIN
  SELECT * INTO inv FROM invitations WHERE token_hash = invitation_token_hash(p_token) FOR UPDATE;
  IF NOT FOUND OR inv.accepted_at IS NOT NULL OR inv.expires_at <= now() OR NOT invitation_still_backed(inv.id) THEN
    RAISE EXCEPTION 'Este enlace ya no sirve.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id AND lower(email) = inv.email) THEN
    RAISE EXCEPTION 'La cuenta no es la de la invitación' USING ERRCODE = '42501';
  END IF;

  -- El candado evita que otra invitación dé acceso entre la comprobación y el alta.
  PERFORM pg_advisory_xact_lock(hashtextextended('aceptar:' || p_user_id, 0));
  SELECT string_agg(l.name, ', ' ORDER BY l.name) INTO v_busy
  FROM memberships m JOIN invitation_locations il ON il.location_id = m.location_id JOIN locations l ON l.id = m.location_id
  WHERE il.invitation_id = inv.id AND m.user_id = p_user_id AND m.is_active;
  IF v_busy IS NOT NULL THEN
    RAISE EXCEPTION 'Ya tenés acceso a: %. Pedile a quien te invitó que haga el cambio.', v_busy USING ERRCODE = 'FR409';
  END IF;

  INSERT INTO memberships (user_id, org_id, location_id, role, is_active)
  SELECT p_user_id, l.org_id, l.id, il.role, true
  FROM invitation_locations il JOIN locations l ON l.id = il.location_id
  WHERE il.invitation_id = inv.id
  ON CONFLICT (user_id, location_id) DO UPDATE SET role = EXCLUDED.role, org_id = EXCLUDED.org_id, is_active = true;

  UPDATE profiles SET full_name = inv.full_name WHERE id = p_user_id AND COALESCE(btrim(full_name), '') = '';
  UPDATE invitations SET accepted_at = now(), accepted_by = p_user_id WHERE id = inv.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.team_check_free(text, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_check_free(text, uuid[], uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
