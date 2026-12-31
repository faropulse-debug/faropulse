-- SF-2: el dueño invita a su equipo, con un rol por local. Idempotente.
--
-- Invita solo a locales donde es dueño, y nunca con el rol de dueño: otro dueño lo suma el
-- administrador. Si quien invitó deja de ser dueño, sus invitaciones sin usar no sirven más.

CREATE OR REPLACE FUNCTION public.is_location_owner(p_location_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM memberships
                 WHERE user_id = auth.uid() AND location_id = p_location_id AND role = 'owner' AND is_active);
$function$;

-- ¿Quien llama maneja esta invitación? Sin usar, sin dueños, y toda de locales suyos.
CREATE OR REPLACE FUNCTION public.team_manages_invitation(p_invitation_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM invitations WHERE id = p_invitation_id AND accepted_at IS NULL)
     AND EXISTS (SELECT 1 FROM invitation_locations WHERE invitation_id = p_invitation_id)
     AND NOT EXISTS (SELECT 1 FROM invitation_locations il WHERE il.invitation_id = p_invitation_id
                     AND (il.role = 'owner' OR NOT is_location_owner(il.location_id)));
$function$;

-- El correo listo para invitar, o un error para mostrar.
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
  IF EXISTS (SELECT 1 FROM platform_admins a JOIN auth.users u ON u.id = a.user_id WHERE lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'No se puede invitar a ese correo. Usá otro.';
  END IF;
  RETURN v_email;
END;
$function$;

-- El equipo y las invitaciones de los locales de los que quien llama es dueño, dentro del
-- cliente del local activo.
CREATE OR REPLACE FUNCTION public.team_overview(p_location_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_org uuid;
  v_mine uuid[];
BEGIN
  IF NOT is_location_owner(p_location_id) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT org_id INTO v_org FROM locations WHERE id = p_location_id;
  SELECT array_agg(l.id) INTO v_mine FROM locations l WHERE l.org_id = v_org AND is_location_owner(l.id);

  RETURN jsonb_build_object(
    'cliente', (SELECT name FROM organizations WHERE id = v_org),
    'locales', (SELECT jsonb_agg(jsonb_build_object('id', id, 'nombre', name) ORDER BY name, id) FROM locations WHERE id = ANY (v_mine)),
    'personas', (SELECT COALESCE(jsonb_agg(p.fila ORDER BY p.nombre, p.correo), '[]') FROM (
      SELECT COALESCE(NULLIF(btrim(pr.full_name), ''), u.email) AS nombre, u.email AS correo, jsonb_build_object(
        'id', u.id, 'nombre', COALESCE(NULLIF(btrim(pr.full_name), ''), u.email), 'correo', u.email,
        'accesos', jsonb_agg(jsonb_build_object('local', m.location_id, 'rol', m.role))) AS fila
      FROM memberships m JOIN auth.users u ON u.id = m.user_id JOIN profiles pr ON pr.id = u.id
      WHERE m.is_active AND m.location_id = ANY (v_mine)
      GROUP BY u.id, u.email, pr.full_name) p),
    'pendientes', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', i.id, 'nombre', i.full_name, 'correo', i.email, 'vencida', i.expires_at <= now(),
        'accesos', (SELECT jsonb_agg(jsonb_build_object('local', il.location_id, 'rol', il.role))
                    FROM invitation_locations il WHERE il.invitation_id = i.id)) ORDER BY i.created_at), '[]')
      FROM invitations i WHERE i.org_id = v_org AND team_manages_invitation(i.id)));
END;
$function$;

-- p_access: [{"local": "<id>", "rol": "manager"}]. Devuelve el código del enlace, por única vez.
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
  v_busy      text;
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

  SELECT string_agg(l.name, ', ' ORDER BY l.name) INTO v_busy
  FROM memberships m JOIN auth.users u ON u.id = m.user_id JOIN locations l ON l.id = m.location_id
  WHERE lower(u.email) = v_email AND m.is_active AND m.location_id = ANY (v_locations);
  IF v_busy IS NOT NULL THEN RAISE EXCEPTION 'Esa persona ya tiene acceso a: %.', v_busy; END IF;

  INSERT INTO invitations (org_id, email, full_name, token_hash, created_by, expires_at)
  VALUES (v_orgs[1], v_email, v_name, invitation_token_hash(v_token), auth.uid(), now() + interval '7 days')
  RETURNING id INTO v_invitation;
  INSERT INTO invitation_locations (invitation_id, location_id, role)
  SELECT v_invitation, l, r FROM unnest(v_locations, v_roles) AS u(l, r);
  RETURN v_token;
END;
$function$;

-- Otro enlace, con el correo corregido si hace falta. El anterior deja de servir.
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
  UPDATE invitations
  SET token_hash = invitation_token_hash(v_token), email = v_email, created_by = auth.uid(), expires_at = now() + interval '7 days'
  WHERE id = p_invitation_id AND accepted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esa invitación ya no está pendiente.'; END IF;
  RETURN v_token;
END;
$function$;

CREATE OR REPLACE FUNCTION public.team_cancel_invitation(p_invitation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT team_manages_invitation(p_invitation_id) THEN RAISE EXCEPTION 'Esa invitación ya no está pendiente.'; END IF;
  DELETE FROM invitations WHERE id = p_invitation_id AND accepted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esa invitación ya no está pendiente.'; END IF;
END;
$function$;

-- ─── El enlace, ahora también para el equipo ─────────────────────────────────

-- Quien invitó al equipo tiene que seguir siendo dueño de esos locales. A un dueño lo invita el
-- administrador, y esa condición no corre.
CREATE OR REPLACE FUNCTION public.invitation_still_backed(p_invitation_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT NOT EXISTS (
    SELECT 1 FROM invitation_locations il JOIN invitations i ON i.id = il.invitation_id
    WHERE il.invitation_id = p_invitation_id AND il.role <> 'owner'
      AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = i.created_by
                      AND m.location_id = il.location_id AND m.role = 'owner' AND m.is_active));
$function$;

CREATE OR REPLACE FUNCTION public.invitation_info(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN i.accepted_at IS NOT NULL THEN jsonb_build_object('estado', 'usada')
    WHEN i.expires_at <= now() OR NOT invitation_still_backed(i.id) THEN jsonb_build_object('estado', 'vencida')
    ELSE jsonb_build_object(
      'estado', 'vigente', 'cliente', o.name, 'nombre', i.full_name, 'correo', i.email,
      'tiene_cuenta', EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = i.email),
      'locales', (SELECT jsonb_agg(jsonb_build_object('nombre', l.name, 'rol', il.role) ORDER BY l.name)
                  FROM invitation_locations il JOIN locations l ON l.id = il.location_id WHERE il.invitation_id = i.id))
  END
  FROM invitations i JOIN organizations o ON o.id = i.org_id
  WHERE i.token_hash = invitation_token_hash(p_token);
$function$;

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
  IF NOT FOUND OR inv.accepted_at IS NOT NULL OR inv.expires_at <= now() OR NOT invitation_still_backed(inv.id) THEN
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

REVOKE ALL ON FUNCTION public.is_location_owner(uuid)            FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.team_manages_invitation(uuid)      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.team_check_email(text)             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.invitation_still_backed(uuid)      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.team_overview(uuid)                FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.team_invite(text, text, jsonb)     FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.team_renew_invitation(uuid, text)  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.team_cancel_invitation(uuid)       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.invitation_info(text)              FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_invitation(text, uuid)      FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_manages_invitation(uuid), public.team_check_email(text), public.invitation_still_backed(uuid),
  public.invitation_info(text), public.accept_invitation(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_location_owner(uuid), public.team_overview(uuid), public.team_invite(text, text, jsonb),
  public.team_renew_invitation(uuid, text), public.team_cancel_invitation(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
