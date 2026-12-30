-- S2-16: registro de uso de la app. Idempotente.
--
-- Guarda quién, con qué rol, en qué local, qué evento y cuándo. Nunca números del
-- negocio: detail solo admite valores de una lista y ms es una duración.
-- Lo escribe y lo lee solo el servidor. Se conserva 12 meses.

CREATE TABLE IF NOT EXISTS public.usage_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role        text,
  location_id uuid REFERENCES public.locations(id) ON DELETE CASCADE,
  event       text NOT NULL,
  detail      text,
  ms          integer,
  CONSTRAINT usage_events_shape_check CHECK (
    CASE event
      WHEN 'ingreso'        THEN detail IS NULL AND ms IS NULL
      WHEN 'local_elegido'  THEN detail IS NULL AND ms IS NULL AND location_id IS NOT NULL
      WHEN 'pestana'        THEN detail IN ('resumen', 'operacion', 'pnl', 'inversion', 'descuentos')
                                 AND detail IS NOT NULL AND ms IS NULL AND location_id IS NOT NULL
      WHEN 'sin_acceso'     THEN detail IN ('sin_locales', 'seccion') AND detail IS NOT NULL AND ms IS NULL
      WHEN 'error_sesion'   THEN detail IN ('sesion', 'locales', 'local_sin_configurar')
                                 AND detail IS NOT NULL AND ms IS NULL
      WHEN 'primer_numero'  THEN detail IS NULL AND ms IS NOT NULL AND ms BETWEEN 0 AND 1800000
                                 AND location_id IS NOT NULL
      ELSE false
    END
  )
);

CREATE INDEX IF NOT EXISTS usage_events_created_at_idx ON public.usage_events (created_at);

ALTER TABLE public.usage_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.usage_events FROM PUBLIC, anon, authenticated;

-- Retención: cada alta borra lo que ya cumplió 12 meses.
CREATE OR REPLACE FUNCTION public.purge_usage_events()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  DELETE FROM usage_events WHERE created_at < now() - interval '12 months';
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_usage_events() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_purge_usage_events ON public.usage_events;
CREATE TRIGGER trg_purge_usage_events AFTER INSERT ON public.usage_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.purge_usage_events();

-- Resumen por semana (lunes a domingo, hora argentina) y local. Un evento sin local
-- es de alguien con varios que todavía no eligió, o que no tiene ninguno.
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
GROUP BY 1, u.location_id, l.name;

REVOKE ALL ON public.usage_weekly FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.usage_weekly TO service_role;

NOTIFY pgrst, 'reload schema';
