-- SF-6: el estado de los clientes ya no consulta financial_results. Esa tabla se lee
-- solo con user_can_read_financials(), sin excepciones. Idempotente.

DROP FUNCTION IF EXISTS public.platform_client_status();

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

REVOKE ALL ON FUNCTION public.platform_client_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_client_status() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
