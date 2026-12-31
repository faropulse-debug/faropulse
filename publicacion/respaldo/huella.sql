-- Una línea por tabla: cuántas filas tiene y una huella de su contenido.
SET timezone = 'UTC'; SET datestyle = 'ISO'; SET intervalstyle = 'postgres'; SET extra_float_digits = 1; SET bytea_output = 'hex';
SET search_path = '';
SELECT n.nspname || '.' || c.relname, h.x
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace,
LATERAL (SELECT pg_catalog.query_to_xml(pg_catalog.format(
  'SELECT count(*) AS n, coalesce(sum(pg_catalog.hashtextextended(t::text, 0)::numeric), 0) AS h FROM %I.%I t', n.nspname, c.relname), false, true, '')::text AS x) h
WHERE c.relkind = 'r' AND n.nspname IN ('public', 'auth', 'supabase_migrations')
ORDER BY (n.nspname || '.' || c.relname) COLLATE "C";
