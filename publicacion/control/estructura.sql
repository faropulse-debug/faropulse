-- RB-6 · Una fila por cada pieza de la estructura de public y supabase_migrations, más lo que
-- las migraciones tocan afuera: triggers, reglas de storage, permisos de esquema y tareas
-- programadas. No lee datos de clientes. Se corre igual en PROD y en una base armada desde cero.
WITH nuestro AS (SELECT * FROM pg_catalog.pg_namespace WHERE nspname IN ('public', 'supabase_migrations')),
rel AS (SELECT c.*, c.oid::regclass::text AS nombre FROM pg_catalog.pg_class c JOIN nuestro n ON n.oid = c.relnamespace
  WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')),
fn AS (SELECT p.*, p.oid::regprocedure::text AS nombre FROM pg_catalog.pg_proc p JOIN nuestro n ON n.oid = p.pronamespace
  WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')),
tipo AS (SELECT t.*, t.oid::regtype::text AS nombre FROM pg_catalog.pg_type t JOIN nuestro n ON n.oid = t.typnamespace WHERE (t.typtype IN ('e', 'd', 'r') OR EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid = t.typrelid AND c.relkind = 'c'))
  AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e'))
SELECT 'tabla' AS parte, nombre AS objeto, relkind::text || ' rls=' || relrowsecurity || ' forzada=' || relforcerowsecurity || ' ' || relowner::regrole || ' ' || relpersistence::text || relreplident::text || ' ' || coalesce(reloptions::text, '')
    || ' ' || coalesce(pg_get_partkeydef(oid), '') || ' ' || coalesce(pg_get_expr(relpartbound, oid), '') || ' ' || coalesce((SELECT string_agg(inhparent::regclass::text, ',' ORDER BY inhseqno) FROM pg_catalog.pg_inherits WHERE inhrelid = rel.oid), '') AS definicion
  FROM rel WHERE relkind IN ('r', 'p', 'v', 'm', 'f')
UNION ALL SELECT 'columna', c.nombre || '.' || a.attname, format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' || a.attidentity::text || a.attgenerated::text || ' ' || coalesce(a.attcollation::regcollation::text, '') || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
  FROM pg_catalog.pg_attribute a JOIN rel c ON c.oid = a.attrelid AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'c') LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attnum > 0 AND NOT a.attisdropped
UNION ALL SELECT 'secuencia', c.nombre, format_type(s.seqtypid, NULL) || ' ' || s.seqstart || ' ' || s.seqincrement || ' ' || s.seqmin || ' ' || s.seqmax || ' ' || s.seqcache || ' ' || s.seqcycle || ' ' || c.relowner::regrole || ' '
    || coalesce((SELECT string_agg(d.refobjid::regclass::text || '.' || d.refobjsubid || d.deptype::text, ',') FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')), '')
  FROM pg_catalog.pg_sequence s JOIN rel c ON c.oid = s.seqrelid
UNION ALL SELECT 'restricción', c.nombre || '.' || k.conname, k.convalidated || ' ' || pg_get_constraintdef(k.oid) FROM pg_catalog.pg_constraint k JOIN rel c ON c.oid = k.conrelid
UNION ALL SELECT 'índice', c.nombre || '.' || i.indexrelid::regclass::text, i.indisvalid || ' ' || pg_get_indexdef(i.indexrelid) FROM pg_catalog.pg_index i JOIN rel c ON c.oid = i.indrelid
UNION ALL SELECT 'vista', nombre, pg_get_viewdef(oid) FROM rel WHERE relkind IN ('v', 'm')
UNION ALL SELECT 'regla de escritura', c.nombre || '.' || r.rulename, r.ev_enabled::text || ' ' || pg_get_ruledef(r.oid) FROM pg_catalog.pg_rewrite r JOIN rel c ON c.oid = r.ev_class WHERE r.rulename <> '_RETURN'
UNION ALL SELECT 'tipo', nombre, typtype::text || ' ' || typowner::regrole || ' ' || typnotnull || ' ' || coalesce(format_type(nullif(typbasetype, 0), typtypmod), '') || ' ' || typcollation::regcollation || ' ' || coalesce(typdefault, '')
    || coalesce((SELECT string_agg(enumlabel, ',' ORDER BY enumsortorder) FROM pg_catalog.pg_enum WHERE enumtypid = tipo.oid), '') || coalesce((SELECT string_agg(conname || pg_get_constraintdef(oid), ',' ORDER BY conname) FROM pg_catalog.pg_constraint WHERE contypid = tipo.oid), '')
    || coalesce((SELECT format_type(rngsubtype, NULL) || ' ' || rngcollation::regcollation || ' ' || rngsubopc || ' ' || rngcanonical || ' ' || rngsubdiff FROM pg_catalog.pg_range WHERE rngtypid = tipo.oid), '') FROM tipo
UNION ALL SELECT 'trigger', n.nspname || '.' || c.relname || '.' || t.tgname, t.tgenabled::text || ' ' || pg_get_triggerdef(t.oid) FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE NOT t.tgisinternal AND (c.relnamespace IN (SELECT oid FROM nuestro) OR t.tgfoid IN (SELECT oid FROM fn))
UNION ALL SELECT 'trigger de evento', evtname, evtevent || ' ' || evtenabled::text || ' ' || coalesce(evttags::text, '') || ' ' || e.evtfoid::regprocedure FROM pg_catalog.pg_event_trigger e JOIN fn ON fn.oid = e.evtfoid
UNION ALL SELECT 'función', nombre, proowner::regrole || ' ' || CASE WHEN prokind IN ('f', 'p', 'w') THEN pg_get_functiondef(oid) ELSE 'agregada' END FROM fn
UNION ALL SELECT 'regla de acceso', schemaname || '.' || tablename || '.' || policyname, permissive || ' ' || roles::text || ' ' || cmd || ' ' || coalesce(qual, '') || ' / ' || coalesce(with_check, '') FROM pg_catalog.pg_policies WHERE schemaname IN ('public', 'supabase_migrations', 'storage')
-- Una regla de acceso no se aplica si la tabla las tiene apagadas.
UNION ALL SELECT 'reglas de storage', relname, 'rls=' || relrowsecurity || ' forzada=' || relforcerowsecurity FROM pg_catalog.pg_class WHERE oid IN (to_regclass('storage.objects'), to_regclass('storage.buckets'))
UNION ALL SELECT 'publicación', pubname, puballtables || ' ' || pubinsert || ' ' || pubupdate || ' ' || pubdelete || ' ' || pubtruncate || ' ' || pubviaroot || ' ' || pubowner::regrole FROM pg_catalog.pg_publication
UNION ALL SELECT 'publicación', p.pubname || ' ' || pt.schemaname || '.' || pt.tablename, coalesce(pt.attnames::text, '') || ' ' || coalesce(pt.rowfilter, '') FROM pg_catalog.pg_publication p JOIN pg_catalog.pg_publication_tables pt USING (pubname) WHERE pt.schemaname IN ('public', 'supabase_migrations')
UNION ALL SELECT 'tareas programadas', 'todas', query_to_xml(CASE WHEN to_regclass('cron.job') IS NULL THEN 'SELECT 1 WHERE false'
  ELSE 'SELECT jobname, schedule, command, nodename, nodeport, database, username, active FROM cron.job ORDER BY jobname, command' END, false, true, '')::text
-- Todos los roles, no solo los de la app. El dueño sale en su pieza y acá solo si cambió lo suyo.
UNION ALL SELECT 'permiso', x.objeto || ' ' || CASE x.grantee WHEN 0 THEN 'todos' ELSE x.grantee::regrole::text END, string_agg(x.privilege_type || CASE WHEN x.is_grantable THEN '*' ELSE '' END || '/' || x.grantor::regrole, ',' ORDER BY x.privilege_type, x.grantor::regrole::text) FROM (
    SELECT nombre AS objeto, (aclexplode(coalesce(relacl, acldefault((CASE relkind WHEN 'S' THEN 's' ELSE 'r' END)::"char", relowner)))).* FROM rel WHERE relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    UNION ALL SELECT c.nombre || '.' || a.attname, (aclexplode(a.attacl)).* FROM pg_catalog.pg_attribute a JOIN rel c ON c.oid = a.attrelid WHERE a.attacl IS NOT NULL
    UNION ALL SELECT nombre, (aclexplode(coalesce(proacl, acldefault('f', proowner)))).* FROM fn
    UNION ALL SELECT 'tipo ' || nombre, (aclexplode(coalesce(typacl, acldefault('T', typowner)))).* FROM tipo
    UNION ALL SELECT 'esquema ' || nspname, (aclexplode(coalesce(nspacl, acldefault('n', nspowner)))).* FROM nuestro
    UNION ALL SELECT 'de fábrica ' || defaclrole::regrole || ' ' || coalesce(n.nspname, 'todos') || ' ' || defaclobjtype::text, (aclexplode(defaclacl)).* FROM pg_catalog.pg_default_acl a LEFT JOIN nuestro n ON n.oid = a.defaclnamespace WHERE a.defaclnamespace = 0 OR n.oid IS NOT NULL) x
  GROUP BY x.objeto, x.grantee
ORDER BY 1, 2
