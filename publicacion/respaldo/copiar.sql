-- La huella y la copia salen de la misma foto: lo que se escriba mientras tanto no las separa.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_export_snapshot() AS foto \gset
\setenv FOTO :foto
\pset format unaligned
\pset tuples_only on
\o /datos/origen.txt
\i /respaldo/huella.sql
-- Lo que la copia no trae, porque no está en ningún esquema nuestro.
\o /datos/despues.sql
SELECT '-- Triggers de evento y tareas programadas';
SELECT format('CREATE EVENT TRIGGER %I ON %s%s EXECUTE FUNCTION %s();', evtname, evtevent,
  CASE WHEN evttags IS NULL THEN '' ELSE ' WHEN TAG IN (' || (SELECT string_agg(quote_literal(t), ', ') FROM unnest(evttags) t) || ')' END, evtfoid::regproc)
FROM pg_event_trigger e JOIN pg_proc p ON p.oid = e.evtfoid WHERE p.pronamespace = 'public'::regnamespace;
SELECT to_regclass('cron.job') IS NOT NULL AS hay_tareas \gset
\if :hay_tareas
SELECT 'CREATE EXTENSION IF NOT EXISTS pg_cron;';
SELECT format('SELECT cron.schedule(%L, %L, %L);', jobname, schedule, command) FROM cron.job WHERE active ORDER BY jobname;
\endif
\o
\! pg_dump --snapshot="$FOTO" --format=custom --no-large-objects --schema=public --schema=auth --schema=supabase_migrations --file=/datos/copia.dump
COMMIT;
