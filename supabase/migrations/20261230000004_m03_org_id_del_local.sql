-- M-03: el org_id de una fila es el de su local
--
-- Un trigger, y no una FK compuesta a locations(id, org_id): una segunda FK entre
-- memberships y locations volvería ambigua la consulta location:locations(...) que
-- hace la app al iniciar sesión. Sin local o sin org no hay nada que comparar.
-- Idempotente.

CREATE OR REPLACE FUNCTION public.enforce_org_matches_location()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.location_id IS NULL OR NEW.org_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM locations l WHERE l.id = NEW.location_id AND l.org_id = NEW.org_id
  ) THEN
    RAISE EXCEPTION '%: org_id no corresponde al location_id', TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_org_matches_location() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.financial_results;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.financial_results
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.memberships;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.product_prices;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.product_prices
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.profiles;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.recipes;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.recipes
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.sales_documents;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.sales_documents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.sales_items;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.sales_items
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.stock_movements;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.upload_events;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.upload_events
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

DROP TRIGGER IF EXISTS trg_org_matches_location ON public.uploads;
CREATE TRIGGER trg_org_matches_location BEFORE INSERT OR UPDATE OF org_id, location_id ON public.uploads
  FOR EACH ROW EXECUTE FUNCTION public.enforce_org_matches_location();

NOTIFY pgrst, 'reload schema';
