-- S2-5: registro de qué migraciones tiene cada ambiente. Idempotente.
--
-- Es la tabla estándar del CLI de Supabase, con columnas de más para saber cuándo se
-- aplicó cada una y si el archivo cambió después. La fila se inserta en la misma
-- transacción que la migración: ver scripts/migraciones.ts.

CREATE SCHEMA IF NOT EXISTS supabase_migrations;

-- Una tabla anterior con el mismo nombre en public se conserva, fuera de la API.
DO $$
DECLARE idx record;
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    FOR idx IN SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'schema_migrations' LOOP
      EXECUTE format('ALTER INDEX public.%I RENAME TO %I', idx.indexname, left(idx.indexname, 50) || '_anterior');
    END LOOP;
    ALTER TABLE public.schema_migrations RENAME TO schema_migrations_anterior;
    ALTER TABLE public.schema_migrations_anterior SET SCHEMA supabase_migrations;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
  version text NOT NULL PRIMARY KEY
);

ALTER TABLE supabase_migrations.schema_migrations
  ADD COLUMN IF NOT EXISTS statements text[],
  ADD COLUMN IF NOT EXISTS name       text,
  ADD COLUMN IF NOT EXISTS sha256     text,
  ADD COLUMN IF NOT EXISTS applied_at timestamptz,
  ADD COLUMN IF NOT EXISTS origin     text;

-- Después de agregar la columna, para que las filas que ya estaban queden sin fecha:
-- no se sabe cuándo se aplicaron.
ALTER TABLE supabase_migrations.schema_migrations ALTER COLUMN applied_at SET DEFAULT now();

COMMENT ON COLUMN supabase_migrations.schema_migrations.origin IS
  'aplicada: registrada al aplicarla. verificada: ya estaba, se comprobó contra la base. NULL: anterior a este registro.';

REVOKE ALL ON SCHEMA supabase_migrations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA supabase_migrations FROM PUBLIC, anon, authenticated;
