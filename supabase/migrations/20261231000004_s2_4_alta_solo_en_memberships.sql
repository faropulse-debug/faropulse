-- S2-4: el alta escribe rol, organización y local solo en memberships. Idempotente.
--
-- profiles guarda una fila por persona: con más de un local, esas tres columnas no
-- pueden decir la verdad. Quedan sin uso y no se borran todavía.

CREATE OR REPLACE FUNCTION public.provision_membership(
  p_user_id     uuid,
  p_org_id      uuid,
  p_location_id uuid,
  p_role        text,
  p_full_name   text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  -- La fila de profiles la crea el trigger on_auth_user_created al dar de alta en Auth.
  UPDATE public.profiles
  SET full_name = COALESCE(p_full_name, full_name)
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'profiles.id = % no existe. El usuario debe crearse primero en Supabase Auth (dispara handle_new_user) antes de llamar a provision_membership().',
      p_user_id;
  END IF;

  INSERT INTO public.memberships (user_id, org_id, location_id, role, is_active)
  VALUES (p_user_id, p_org_id, p_location_id, p_role, true)
  ON CONFLICT (user_id, location_id) DO UPDATE SET
    org_id    = EXCLUDED.org_id,
    role      = EXCLUDED.role,
    is_active = true;
END;
$$;

REVOKE ALL ON FUNCTION public.provision_membership(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_membership(uuid, uuid, uuid, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
