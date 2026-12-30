-- S2-5: las migraciones anteriores al registro figuran como heredadas, sin verificar.
-- No se certifica lo que no se puede probar. Idempotente.

UPDATE supabase_migrations.schema_migrations
SET origin = 'heredada, sin verificar'
WHERE origin = 'verificada';

COMMENT ON COLUMN supabase_migrations.schema_migrations.origin IS
  'aplicada: registrada al aplicarla. heredada, sin verificar: anterior al registro. NULL: fila anterior a esta columna.';
