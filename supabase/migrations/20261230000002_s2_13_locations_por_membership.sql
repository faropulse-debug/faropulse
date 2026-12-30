-- S2-13: cada usuario ve los locales donde tiene membership activa
-- Mismo criterio que el resto de las tablas: user_has_membership(). Idempotente.

DROP POLICY IF EXISTS locations_select_own_org ON public.locations;
DROP POLICY IF EXISTS locations_select_own_location ON public.locations;
CREATE POLICY locations_select_own_location ON public.locations
  FOR SELECT TO authenticated
  USING (public.user_has_membership(id));
