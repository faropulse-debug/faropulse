-- S2-10: las restricciones de valores que ya rigen en PROD, versionadas. Idempotente:
-- donde ya existen no cambia nada.
--
-- profiles.role está en desuso: el rol de cada persona vive en memberships, por local.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'profiles_role_check' AND conrelid = 'public.profiles'::regclass) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check
      CHECK (role = ANY (ARRAY['owner', 'manager']));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'organizations_plan_check' AND conrelid = 'public.organizations'::regclass) THEN
    ALTER TABLE public.organizations ADD CONSTRAINT organizations_plan_check
      CHECK (plan = ANY (ARRAY['starter', 'pro', 'enterprise']));
  END IF;
END $$;
