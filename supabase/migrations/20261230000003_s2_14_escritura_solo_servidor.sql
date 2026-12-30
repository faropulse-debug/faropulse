-- S2-14: los datos del negocio se escriben solo desde el servidor
--
-- La app carga con service_role, que no pasa por estas policies ni por estos
-- permisos. La lectura directa no cambia. Idempotente.

DROP POLICY IF EXISTS financial_results_insert ON public.financial_results;
DROP POLICY IF EXISTS financial_results_delete ON public.financial_results;
DROP POLICY IF EXISTS product_prices_insert ON public.product_prices;
DROP POLICY IF EXISTS product_prices_delete ON public.product_prices;
DROP POLICY IF EXISTS recipes_insert ON public.recipes;
DROP POLICY IF EXISTS recipes_delete ON public.recipes;
DROP POLICY IF EXISTS sales_documents_insert ON public.sales_documents;
DROP POLICY IF EXISTS sales_documents_delete ON public.sales_documents;
DROP POLICY IF EXISTS "members can insert sales_items" ON public.sales_items;
DROP POLICY IF EXISTS "members can delete sales_items" ON public.sales_items;
DROP POLICY IF EXISTS stock_movements_insert ON public.stock_movements;
DROP POLICY IF EXISTS stock_movements_delete ON public.stock_movements;
DROP POLICY IF EXISTS upload_events_insert ON public.upload_events;
DROP POLICY IF EXISTS upload_events_delete ON public.upload_events;
DROP POLICY IF EXISTS uploads_insert ON public.uploads;

REVOKE INSERT, DELETE ON TABLE
  public.financial_results,
  public.product_prices,
  public.recipes,
  public.sales_documents,
  public.sales_items,
  public.stock_movements,
  public.upload_events,
  public.uploads
FROM authenticated;
