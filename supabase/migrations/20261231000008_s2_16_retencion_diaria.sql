-- S2-16: la retención de 12 meses no depende de que entren eventos nuevos. Idempotente.
--
-- Una tarea diaria borra lo vencido (03:17, hora argentina) y reemplaza al trigger. La
-- consulta semanal tampoco muestra lo que venció ese mismo día.

CREATE EXTENSION IF NOT EXISTS pg_cron;

DROP TRIGGER IF EXISTS trg_purge_usage_events ON public.usage_events;
DROP FUNCTION IF EXISTS public.purge_usage_events();

SELECT cron.schedule('purge_usage_events', '17 6 * * *',
  $$DELETE FROM public.usage_events WHERE created_at < now() - interval '12 months'$$);

CREATE OR REPLACE VIEW public.usage_weekly WITH (security_invoker = true) AS
SELECT
  date_trunc('week', u.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date AS semana,
  COALESCE(l.name, '(sin local)')                                AS local,
  count(DISTINCT u.user_id)                                      AS usuarios_activos,
  count(*) FILTER (WHERE u.event = 'ingreso')                    AS ingresos,
  count(*) FILTER (WHERE u.event = 'sin_acceso')                 AS pantallas_sin_acceso,
  count(*) FILTER (WHERE u.event = 'error_sesion')               AS errores_de_sesion,
  round((percentile_cont(0.5) WITHIN GROUP (ORDER BY u.ms) / 1000)::numeric, 1) AS primer_numero_mediana_seg,
  round((percentile_cont(0.9) WITHIN GROUP (ORDER BY u.ms) / 1000)::numeric, 1) AS primer_numero_p90_seg
FROM public.usage_events u
LEFT JOIN public.locations l ON l.id = u.location_id
WHERE u.created_at >= now() - interval '12 months'
GROUP BY 1, u.location_id, l.name;

NOTIFY pgrst, 'reload schema';
