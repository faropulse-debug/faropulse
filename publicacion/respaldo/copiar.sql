-- La huella y la copia salen de la misma foto: lo que se escriba mientras tanto no las separa.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_export_snapshot() AS foto \gset
\setenv FOTO :foto
\pset format unaligned
\pset tuples_only on
\o /datos/origen.txt
\i /respaldo/huella.sql
\o
\! pg_dump --snapshot="$FOTO" --format=custom --no-large-objects --schema=public --schema=auth --schema=supabase_migrations --file=/datos/copia.dump
COMMIT;
