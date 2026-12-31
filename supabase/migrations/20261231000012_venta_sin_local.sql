-- SF-1: una venta sin organización o sin local da error, no se asigna a nadie. Idempotente.
--
-- El dato sale siempre de quien la carga. Ninguna de estas columnas puede tener un valor
-- por defecto ni quedar vacía.

ALTER TABLE public.sales_documents
  ALTER COLUMN org_id      DROP DEFAULT,
  ALTER COLUMN location_id DROP DEFAULT,
  ALTER COLUMN org_id      SET NOT NULL,
  ALTER COLUMN location_id SET NOT NULL;

ALTER TABLE public.sales_items
  ALTER COLUMN org_id      DROP DEFAULT,
  ALTER COLUMN location_id DROP DEFAULT,
  ALTER COLUMN org_id      SET NOT NULL,
  ALTER COLUMN location_id SET NOT NULL;

NOTIFY pgrst, 'reload schema';
