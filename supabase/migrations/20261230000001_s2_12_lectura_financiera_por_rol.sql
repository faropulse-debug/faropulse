-- S2-12: quién lee los datos financieros (P&L) de un local
--
-- Decisión de producto: owner, manager y super_admin de ESE local, igual que la
-- pestaña P&L (TABS en app/dashboard/owner/v2/page.tsx). La regla vive en una sola
-- función, que usan tanto la RPC como la lectura directa de la tabla.
-- Sin permiso, ambas devuelven 0 filas. Idempotente.

CREATE OR REPLACE FUNCTION public.user_can_read_financials(p_location_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM memberships m
    WHERE m.user_id     = auth.uid()
      AND m.is_active    = true
      AND m.location_id  = p_location_id
      AND m.role IN ('owner', 'manager', 'super_admin')  -- == pestaña P&L
  );
$function$;

REVOKE ALL ON FUNCTION public.user_can_read_financials(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_can_read_financials(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_financial_results(p_location_id uuid)
 RETURNS TABLE(periodo text, categoria text, concepto text, monto numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT periodo, categoria, concepto, monto
  FROM financial_results
  WHERE location_id = p_location_id
    AND public.user_can_read_financials(p_location_id)
  ORDER BY periodo ASC, categoria ASC;
$function$;

DROP POLICY IF EXISTS financial_results_select ON public.financial_results;
CREATE POLICY financial_results_select ON public.financial_results
  FOR SELECT TO authenticated
  USING (public.user_can_read_financials(location_id));

NOTIFY pgrst, 'reload schema';
