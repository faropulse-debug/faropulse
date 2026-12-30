-- SF-6: administrador de plataforma. Datos y permisos, sin pantalla. Idempotente.
--
-- Es una cuenta aparte: no tiene memberships, y nada responde sin doble verificación
-- (aal2). Ve el estado de todos los clientes, no sus números. Para verlos abre una
-- sesión de soporte sobre un cliente, con motivo y tiempo limitado. Es de solo lectura
-- y el dueño de ese cliente la ve.

CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Si se borra la cuenta, la sesión queda: es el registro que ve el dueño.
CREATE TABLE IF NOT EXISTS public.support_sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id   uuid REFERENCES public.platform_admins(user_id) ON DELETE SET NULL,
  org_id     uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  reason     text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ended_at   timestamptz,
  -- El dueño lo lee: al menos 10 letras o números, no solo espacios o signos.
  CONSTRAINT support_sessions_reason_check CHECK (
    length(regexp_replace(reason, '[^[:alnum:]]', '', 'g')) >= 10 AND length(reason) <= 500),
  CONSTRAINT support_sessions_duration_check CHECK (
    expires_at > started_at AND expires_at <= started_at + interval '2 hours')
);

CREATE INDEX IF NOT EXISTS support_sessions_admin_idx ON public.support_sessions (admin_id, expires_at);
CREATE INDEX IF NOT EXISTS support_sessions_org_idx   ON public.support_sessions (org_id, started_at);

ALTER TABLE public.platform_admins  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_admins, public.support_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.support_sessions TO authenticated;

-- ─── Cuenta aparte ───────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.enforce_platform_admin_separate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Dos altas simultáneas de la misma cuenta esperan una a la otra.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text, 0));

  IF TG_TABLE_NAME = 'platform_admins' THEN
    IF EXISTS (SELECT 1 FROM memberships WHERE user_id = NEW.user_id) THEN
      RAISE EXCEPTION 'Una cuenta con locales no puede ser administradora de plataforma' USING ERRCODE = '23514';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM platform_admins WHERE user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'Una cuenta administradora de plataforma no puede tener locales' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_platform_admin_separate() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_platform_admin_separate ON public.platform_admins;
CREATE TRIGGER trg_platform_admin_separate BEFORE INSERT OR UPDATE OF user_id ON public.platform_admins
  FOR EACH ROW EXECUTE FUNCTION public.enforce_platform_admin_separate();

DROP TRIGGER IF EXISTS trg_platform_admin_separate ON public.memberships;
CREATE TRIGGER trg_platform_admin_separate BEFORE INSERT OR UPDATE OF user_id ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public.enforce_platform_admin_separate();

-- ─── Permisos ────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.is_platform_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(auth.jwt() ->> 'aal', '') = 'aal2'
     AND EXISTS (SELECT 1 FROM platform_admins WHERE user_id = auth.uid() AND is_active);
$function$;

CREATE OR REPLACE FUNCTION public.has_support_access(p_location_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(auth.jwt() ->> 'aal', '') = 'aal2' AND EXISTS (
    SELECT 1
    FROM support_sessions s
    JOIN platform_admins a ON a.user_id = s.admin_id AND a.is_active
    JOIN locations l       ON l.org_id = s.org_id
    WHERE l.id = p_location_id
      AND s.admin_id = auth.uid()
      AND s.ended_at IS NULL
      AND s.expires_at > now()
  );
$function$;

-- Estas dos funciones solo deciden lecturas. Las escrituras usan user_has_write_role(),
-- que no cambia: el soporte no modifica nada.
--
-- Las políticas las evalúan fila por fila: en plpgsql el plan se guarda entre llamadas, y
-- quien no pasó la doble verificación ni llega a consultar el soporte.
CREATE OR REPLACE FUNCTION public.user_has_membership(p_location_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM memberships m
    WHERE m.user_id     = auth.uid()
      AND m.is_active    = true
      AND m.location_id  = p_location_id
  ) THEN
    RETURN true;
  END IF;

  IF COALESCE(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
    RETURN false;
  END IF;
  RETURN public.has_support_access(p_location_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.user_can_read_financials(p_location_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM memberships m
    WHERE m.user_id     = auth.uid()
      AND m.is_active    = true
      AND m.location_id  = p_location_id
      AND m.role IN ('owner', 'manager', 'super_admin')  -- == pestaña P&L
  ) THEN
    RETURN true;
  END IF;

  IF COALESCE(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
    RETURN false;
  END IF;
  RETURN public.has_support_access(p_location_id);
END;
$function$;

DROP POLICY IF EXISTS support_sessions_select ON public.support_sessions;
CREATE POLICY support_sessions_select ON public.support_sessions
  FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.org_id = support_sessions.org_id AND m.user_id = auth.uid() AND m.is_active AND m.role = 'owner'
  ));

-- ─── Lo que puede hacer ──────────────────────────────────────────────────────

-- Abrir otra sesión cierra la anterior: se mira un cliente a la vez.
CREATE OR REPLACE FUNCTION public.platform_start_support(p_org_id uuid, p_reason text, p_minutes integer DEFAULT 60)
 RETURNS public.support_sessions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  session support_sessions;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 1));
  UPDATE support_sessions SET ended_at = now()
  WHERE admin_id = auth.uid() AND ended_at IS NULL AND expires_at > now();

  INSERT INTO support_sessions (admin_id, org_id, reason, expires_at)
  VALUES (auth.uid(), p_org_id, btrim(p_reason), now() + make_interval(mins => p_minutes))
  RETURNING * INTO session;
  RETURN session;
END;
$function$;

CREATE OR REPLACE FUNCTION public.platform_end_support()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  UPDATE support_sessions SET ended_at = now()
  WHERE admin_id = auth.uid() AND ended_at IS NULL AND expires_at > now();
END;
$function$;

-- Estado por local, sin montos ni cantidades del negocio. No consulta financial_results:
-- esa tabla se lee solo con user_can_read_financials().
CREATE OR REPLACE FUNCTION public.platform_client_status()
 RETURNS TABLE(
  org_id              uuid,
  cliente             text,
  plan                text,
  location_id         uuid,
  local               text,
  alta                timestamptz,
  usuarios_activos    bigint,
  ultimo_uso          timestamptz,
  ultima_carga        timestamptz,
  configurado         boolean,
  sin_acceso_7d       bigint,
  errores_sesion_7d   bigint
 )
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    o.id, o.name, o.plan, l.id, l.name, l.created_at,
    (SELECT count(*) FROM memberships m WHERE m.location_id = l.id AND m.is_active),
    (SELECT max(u.created_at) FROM usage_events u WHERE u.location_id = l.id),
    (SELECT max(f.last_upload) FROM data_freshness f WHERE f.location_id = l.id),
    EXISTS (SELECT 1 FROM location_business_config c WHERE c.location_id = l.id),
    (SELECT count(*) FROM usage_events u WHERE u.location_id = l.id AND u.event = 'sin_acceso'
       AND u.created_at > now() - interval '7 days'),
    (SELECT count(*) FROM usage_events u WHERE u.location_id = l.id AND u.event = 'error_sesion'
       AND u.created_at > now() - interval '7 days')
  FROM organizations o
  LEFT JOIN locations l ON l.org_id = o.id
  ORDER BY o.name, l.name;
END;
$function$;

REVOKE ALL ON FUNCTION public.is_platform_admin()                         FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_support_access(uuid)                    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_start_support(uuid, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_end_support()                      FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_client_status()                    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin()                         TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_support_access(uuid)                    TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_start_support(uuid, text, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_end_support()                      TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_client_status()                    TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
