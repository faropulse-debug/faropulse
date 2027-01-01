-- Un cliente nuevo no ve pedidos que no existen ni supuestos de otro local. Idempotente.

-- ─── Un período sin ventas da 0 pedidos ──────────────────────────────────────
-- El LEFT JOIN deja una fila vacía cuando no hay ventas, y documento_peso(NULL, NULL) vale 1.
-- Es la única función que cuenta pedidos así: las demás agrupan ventas que existen.
CREATE OR REPLACE FUNCTION public.get_ventas_periodo(p_location_id uuid, p_desde date, p_hasta date)
 RETURNS TABLE(desde date, hasta date, ventas numeric, pedidos bigint, comensales bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH corte AS (
    SELECT LEAST(p_hasta, MAX(d.fecha_caja)) AS hasta_efectivo
    FROM sales_documents d
    WHERE d.location_id = p_location_id
  )
  SELECT
    p_desde                                                                     AS desde,
    corte.hasta_efectivo                                                        AS hasta,
    COALESCE(SUM(d.total), 0)                                                   AS ventas,
    COALESCE(SUM(public.documento_peso(d.tipo_documento, d.total))
      FILTER (WHERE d.location_id IS NOT NULL), 0)::bigint                      AS pedidos,
    COALESCE(SUM(d.comensales), 0)                                              AS comensales
  FROM corte
  LEFT JOIN sales_documents d
    ON d.location_id = p_location_id
   AND d.fecha_caja BETWEEN p_desde AND corte.hasta_efectivo
  WHERE public.user_has_membership(p_location_id)
  GROUP BY corte.hasta_efectivo;
$function$;

-- ─── Los supuestos de la proyección, por local ───────────────────────────────
-- Estaban escritos en el gráfico. Mismas claves que lib/business-config.ts.
ALTER TABLE public.location_business_config DROP CONSTRAINT IF EXISTS location_business_config_key_unit_check;
ALTER TABLE public.location_business_config ADD CONSTRAINT location_business_config_key_unit_check CHECK (
    (key = 'inversion_ars'            AND unit = 'ARS')   OR
    (key = 'benchmark_laboral_pct'    AND unit = 'pct')   OR
    (key = 'cv_umbral_saludable_pct'  AND unit = 'pct')   OR
    (key = 'cv_umbral_elevado_pct'    AND unit = 'pct')   OR
    (key = 'mc_objetivo_pct'          AND unit = 'ratio') OR
    (key = 'comensales_por_dia'       AND unit = 'comensales_dia') OR
    (key = 'inflacion_mensual'        AND unit = 'pct')   OR
    (key = 'delivery_pct'             AND unit = 'pct')   OR
    (key = 'cv_pct_proyeccion'        AND unit = 'pct')   OR
    (key = 'cf_crecimiento_mensual'   AND unit = 'pct')   OR
    (key = 'regalias_pct'             AND unit = 'pct')   OR
    (key = 'diciembre_estacional_pct' AND unit = 'pct')
  );
COMMENT ON TABLE public.location_business_config IS
  'Configuración de negocio por local (clave/valor). Fila ausente = no configurado, nunca un valor de otro local.';

-- ─── Borrar un cliente sin recorrer todas las ventas ─────────────────────────
CREATE INDEX IF NOT EXISTS sales_documents_org_id_idx ON public.sales_documents (org_id);
CREATE INDEX IF NOT EXISTS sales_items_org_id_idx ON public.sales_items (org_id);

NOTIFY pgrst, 'reload schema';
