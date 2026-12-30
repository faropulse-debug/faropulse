-- SF-6: mismos permisos, más rápidos. Idempotente.
--
-- Las políticas evalúan estas funciones fila por fila. En plpgsql el plan se guarda
-- entre llamadas, y quien no pasó la doble verificación ni llega a consultar el soporte.
-- Rechazar la lectura directa de 18.819 ventas: de 6,6 s a 0,6 s.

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

NOTIFY pgrst, 'reload schema';
