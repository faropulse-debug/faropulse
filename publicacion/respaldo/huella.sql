-- Una línea por tabla, con cuántas filas tiene y una huella de su contenido, y una por cada
-- parte de la estructura.
SET timezone = 'UTC'; SET datestyle = 'ISO'; SET intervalstyle = 'postgres'; SET extra_float_digits = 1; SET bytea_output = 'hex';
SET search_path = '';
WITH nuestro AS (SELECT oid, nspname FROM pg_catalog.pg_namespace WHERE nspname IN ('public', 'supabase_migrations')),
rel AS (SELECT c.*, n.nspname FROM pg_catalog.pg_class c JOIN nuestro n ON n.oid = c.relnamespace),
estructura(parte, definicion) AS (
  SELECT 'columnas', a.attrelid::regclass || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || a.attnotnull || a.attidentity || a.attgenerated || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
    FROM pg_catalog.pg_attribute a JOIN rel ON rel.oid = a.attrelid AND rel.relkind IN ('r', 'v', 'm', 'p') LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attnum > 0 AND NOT a.attisdropped
  UNION ALL SELECT 'restricciones', conrelid::regclass || ' ' || conname || ' ' || convalidated || pg_get_constraintdef(c.oid) FROM pg_catalog.pg_constraint c JOIN nuestro n ON n.oid = c.connamespace
  UNION ALL SELECT 'índices', pg_get_indexdef(indexrelid) FROM pg_catalog.pg_index i JOIN rel ON rel.oid = i.indrelid
  UNION ALL SELECT 'vistas', rel.oid::regclass || pg_get_viewdef(rel.oid) FROM rel WHERE relkind IN ('v', 'm')
  UNION ALL SELECT 'triggers', tgenabled || pg_get_triggerdef(t.oid) FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE NOT tgisinternal AND n.nspname IN ('public', 'auth', 'supabase_migrations')
  UNION ALL SELECT 'triggers de evento', evtname || evtevent || evtenabled || evtfoid::regproc || coalesce(evttags::text, '') FROM pg_catalog.pg_event_trigger e JOIN pg_catalog.pg_proc p ON p.oid = e.evtfoid JOIN nuestro n ON n.oid = p.pronamespace
  UNION ALL SELECT 'funciones', pg_get_functiondef(p.oid) FROM pg_catalog.pg_proc p JOIN nuestro n ON n.oid = p.pronamespace WHERE prokind IN ('f', 'p')
  UNION ALL SELECT 'reglas de acceso', schemaname || tablename || policyname || permissive || roles::text || cmd || coalesce(qual, '') || coalesce(with_check, '') FROM pg_catalog.pg_policies WHERE schemaname IN ('public', 'supabase_migrations')
  UNION ALL SELECT 'reglas activas', oid::regclass || ' ' || relrowsecurity || relforcerowsecurity FROM rel WHERE relkind = 'r'
  UNION ALL SELECT 'permisos', kind || obj || ' ' || CASE grantee WHEN 0 THEN 'todos' ELSE grantee::regrole::text END || ' ' || privilege_type || is_grantable FROM (
    SELECT 'tabla ' AS kind, oid::regclass::text AS obj, (aclexplode(coalesce(relacl, acldefault(CASE relkind WHEN 'S' THEN 's' ELSE 'r' END::"char", relowner)))).* FROM rel WHERE relkind IN ('r', 'v', 'm', 'S')
    UNION ALL SELECT 'columna ', a.attrelid::regclass || '.' || a.attname, (aclexplode(a.attacl)).* FROM pg_catalog.pg_attribute a JOIN rel ON rel.oid = a.attrelid WHERE a.attacl IS NOT NULL
    UNION ALL SELECT 'función ', p.oid::regprocedure::text, (aclexplode(coalesce(proacl, acldefault('f', proowner)))).* FROM pg_catalog.pg_proc p JOIN nuestro n ON n.oid = p.pronamespace) x
  UNION ALL SELECT 'tareas programadas', query_to_xml(CASE WHEN to_regclass('cron.job') IS NULL THEN 'SELECT 1 WHERE false' ELSE 'SELECT jobname, schedule, command, active FROM cron.job ORDER BY 1' END, false, true, '')::text
)
SELECT n.nspname || '.' || c.relname AS parte, h.x
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace,
LATERAL (SELECT query_to_xml(format(
  'SELECT count(*) AS n, coalesce(sum(pg_catalog.hashtextextended(t::text, 0)::numeric), 0) AS h FROM %I.%I t', n.nspname, c.relname), false, true, '')::text AS x) h
WHERE c.relkind = 'r' AND n.nspname IN ('public', 'auth', 'supabase_migrations')
UNION ALL
SELECT parte, count(*) || ' ' || sum(hashtextextended(definicion, 0)::numeric) FROM estructura GROUP BY parte
ORDER BY 1;
