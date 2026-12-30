/**
 * Completa el registro de un ambiente que ya tenía migraciones antes de S2-5: arma el SQL
 * que comprueba cada una contra esa base y registra solo las que pasan. No las vuelve a
 * ejecutar. Lo esperado se lee de STG, que ya fue comparada con el repo.
 */
import type { MigrationFile } from './migration-registry'

export interface Marker { version: string; kind: string; name: string }
export interface ExpectedMarker extends Marker { exists: boolean }

/** Objetos que crea cada migración. Los que otra quitó después también cuentan: no deben estar. */
export function readMarkers(files: MigrationFile[]): Marker[] {
  return files.flatMap(({ version, sql }) => {
    const code = sql.replace(/--[^\n]*/g, '').replaceAll('"', '')
    const found = new Set<string>()
    const add = (kind: string, name: string) => { if (name.toUpperCase() !== 'AS') found.add(`${kind}|${name}`) }
    const all = (re: RegExp) => [...code.matchAll(re)]
    for (const m of all(/CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?(\w+)/gi)) add('table', m[1])
    for (const m of all(/CREATE (?:OR REPLACE )?FUNCTION (?:public\.)?(\w+)/gi)) add('function', m[1])
    for (const m of all(/CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?(\w+)/gi)) add('index', m[1])
    for (const m of all(/CREATE TRIGGER (\w+)/gi)) add('trigger', m[1])
    for (const m of all(/CREATE EVENT TRIGGER (\w+)/gi)) add('event', m[1])
    for (const m of all(/CREATE POLICY ([\w ]+?)\s+ON (?:public\.)?(\w+)/gi)) add('policy', `${m[2]}.${m[1]}`)
    for (const m of all(/ALTER TABLE (?:IF EXISTS )?(?:ONLY )?(?:public\.)?(\w+)([^;]*)/gi)) {
      for (const c of m[2].matchAll(/ADD COLUMN (?:IF NOT EXISTS )?(\w+)/gi)) add('column', `${m[1]}.${c[1]}`)
      for (const c of m[2].matchAll(/ADD CONSTRAINT (\w+)/gi)) add('constraint', c[1])
    }
    return [...found].map(f => ({ version, kind: f.split('|')[0], name: f.split('|')[1] }))
  })
}

/** Las que no dejan un objeto con nombre. La condición es verdadera si algo está mal. */
const OTHER_CHECKS: Record<string, { problem: string; sql: string }> = {
  '20260606000001': {
    problem: 'sigue el índice viejo de 5 campos',
    sql: `EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname ILIKE '%5field%')`,
  },
  '20260624000002': {
    problem: 'hay ítems sin item_hash',
    sql: 'EXISTS (SELECT 1 FROM public.sales_items WHERE item_hash IS NULL)',
  },
  '20261230000003': {
    problem: 'los datos del negocio aceptan escrituras directas',
    sql: `EXISTS (SELECT 1 FROM unnest(ARRAY['sales_documents', 'sales_items', 'financial_results', 'uploads',
      'upload_events', 'recipes', 'product_prices', 'stock_movements']) t
      WHERE has_table_privilege('authenticated', 'public.' || t, 'INSERT, DELETE'))`,
  },
}

const EXISTS = `CASE kind
  WHEN 'table'      THEN to_regclass('public.' || name) IS NOT NULL
  WHEN 'function'   THEN EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = name)
  WHEN 'index'      THEN EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = name)
  WHEN 'column'     THEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name || '.' || column_name = name)
  WHEN 'constraint' THEN EXISTS (SELECT 1 FROM pg_constraint WHERE conname = name)
  WHEN 'policy'     THEN EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename || '.' || policyname = name)
  WHEN 'trigger'    THEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = name AND NOT tgisinternal)
  WHEN 'event'      THEN EXISTS (SELECT 1 FROM pg_event_trigger WHERE evtname = name)
END`
const SIGNATURE = `proname || '(' || pg_get_function_identity_arguments(oid) || ')'`
const BODY_HASH = `md5(regexp_replace(prosrc, '\\s+', ' ', 'g'))`

const values = (rows: (string | boolean)[][]) =>
  rows.map(r => `  (${r.map(v => typeof v === 'string' ? `'${v.replaceAll("'", "''")}'` : v).join(', ')})`).join(',\n')

/** Para leer de STG lo esperado. */
export const expectedMarkersSql = (markers: Marker[]) =>
  `SELECT version, kind, name, ${EXISTS} AS exists FROM (VALUES\n${values(markers.map(m => [m.version, m.kind, m.name]))}\n) t(version, kind, name)`
export const functionHashesSql =
  `SELECT ${SIGNATURE} AS signature, ${BODY_HASH} AS hash FROM pg_proc WHERE pronamespace = 'public'::regnamespace`

/** Deja en la tabla temporal historial_control por qué no se registró cada una de las que faltan. */
export function buildHistory(files: MigrationFile[], expected: ExpectedMarker[], hashes: { signature: string; hash: string }[]): string {
  // El contenido de una función corresponde a la última migración que la define.
  const lastDefinition = new Map(expected.filter(m => m.kind === 'function' && m.exists).map(m => [m.name, m.version]))
  const bodies = hashes.flatMap(h => {
    const version = lastDefinition.get(h.signature.split('(')[0])
    return version ? [[version, h.signature, h.hash]] : []
  })
  const others = files.flatMap(({ version }) => {
    const other = OTHER_CHECKS[version]
    if (other) return [`UNION ALL SELECT '${version}', '${other.problem}' WHERE ${other.sql}`]
    return expected.some(m => m.version === version) ? [] : [`UNION ALL SELECT '${version}', 'no tiene un objeto para comprobar'`]
  })

  return `CREATE TEMP TABLE historial_control ON COMMIT PRESERVE ROWS AS
SELECT version, kind || ' ' || name || CASE WHEN expected THEN ' no existe' ELSE ' debería haberse quitado' END AS problema
FROM (SELECT version, kind, name, expected, ${EXISTS} AS found FROM (VALUES
${values(expected.map(m => [m.version, m.kind, m.name, m.exists]))}
) t(version, kind, name, expected)) c WHERE found IS DISTINCT FROM expected
UNION ALL
SELECT version, 'la función ' || signature || ' tiene otro contenido' FROM (VALUES
${values(bodies)}
) t(version, signature, hash) WHERE NOT EXISTS (
  SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND ${SIGNATURE} = signature AND ${BODY_HASH} = hash)
${others.join('\n')};

INSERT INTO supabase_migrations.schema_migrations (version, name, sha256, applied_at, origin)
SELECT version, name, sha256, NULL, 'verificada' FROM (VALUES
${values(files.map(f => [f.version, f.name, f.sha256]))}
) t(version, name, sha256) WHERE NOT EXISTS (SELECT 1 FROM historial_control c WHERE c.version = t.version)
ON CONFLICT (version) DO UPDATE SET
  name = EXCLUDED.name, sha256 = EXCLUDED.sha256, origin = EXCLUDED.origin
  WHERE schema_migrations.sha256 IS NULL;
`
}
