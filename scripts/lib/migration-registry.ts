import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'

export interface MigrationFile { version: string; name: string; file: string; sql: string; sha256: string }
export interface RegistryRow  { version: string; sha256: string | null; origin: string | null }

export interface RegistryStatus {
  /** En el repo y no en el registro. */
  pending: MigrationFile[]
  /** El archivo cambió después de registrarse: una migración aplicada no se edita. */
  altered: MigrationFile[]
  /** En el registro y no en esta rama: la aplicó otra rama, o se perdió el archivo. */
  unknown: string[]
}

/** Los saltos de línea no cuentan: Windows y Linux dan el mismo valor. */
export const sha256 = (sql: string) => createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex')

export function readMigrations(dir = path.join(process.cwd(), 'supabase', 'migrations')): MigrationFile[] {
  return fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(file => {
    const match = file.match(/^(\d+)_(\w+)\.sql$/)
    if (!match) throw new Error(`Nombre de migración inválido: ${file}`)
    const sql = fs.readFileSync(path.join(dir, file), 'utf8')
    return { version: match[1], name: match[2], file, sql, sha256: sha256(sql) }
  })
}

export function compareRegistry(files: MigrationFile[], rows: RegistryRow[]): RegistryStatus {
  const byVersion = new Map(rows.map(r => [r.version, r]))
  const inRepo = new Set(files.map(f => f.version))
  return {
    pending: files.filter(f => !byVersion.has(f.version)),
    altered: files.filter(f => {
      const registered = byVersion.get(f.version)?.sha256
      return registered != null && registered !== f.sha256
    }),
    unknown: rows.map(r => r.version).filter(v => !inRepo.has(v)),
  }
}

/** Textos, nombres entre comillas, cuerpos $$…$$ y comentarios de línea. */
const NOT_CODE = /--[^\n]*|\be'(?:\\[\s\S]|''|[^'\\])*'|'(?:''|[^'])*'|"[^"]*"|\$(\w*)\$[\s\S]*?\$\1\$/iy

/** El archivo sin lo que no son sentencias. En Postgres un comentario puede tener otro adentro. */
function codeOnly(sql: string): string {
  let code = ''
  for (let i = 0; i < sql.length;) {
    if (sql.startsWith('/*', i)) {
      let depth = 0
      do {
        if (sql.startsWith('/*', i)) { depth++; i += 2 }
        else if (sql.startsWith('*/', i)) { depth--; i += 2 }
        else i++
      } while (depth > 0 && i < sql.length)
      code += ' '
      continue
    }
    NOT_CODE.lastIndex = i
    const skipped = NOT_CODE.exec(sql)?.[0]
    code += skipped ? ' ' : sql[i]
    i += skipped?.length ?? 1
  }
  return code
}

/** Un COMMIT dentro del archivo dejaría la migración aplicada y sin registrar. */
function assertTransactional(m: MigrationFile) {
  const statements = codeOnly(m.sql).split(';')
  if (statements.some(s => /^\s*(BEGIN|START|COMMIT|END|ROLLBACK|ABORT|PREPARE\s+TRANSACTION)\b/i.test(s) || /\bCONCURRENTLY\b/i.test(s))) {
    throw new Error(`${m.file} maneja su propia transacción: no se puede aplicar y registrar en un solo paso`)
  }
}

/** Guarda en la sesión el id de la transacción: sobrevive a un COMMIT y se pierde con un ROLLBACK. */
const REMEMBER_XACT = `SELECT set_config('faro.transaccion', pg_current_xact_id()::text, false);`
/** El control que no depende de leer el archivo: tiene que seguir siendo la misma transacción. */
const assertSameXact = (what: string) => `DO $transaccion$ BEGIN
  IF current_setting('faro.transaccion', true) IS DISTINCT FROM pg_current_xact_id()::text THEN
    RAISE EXCEPTION '${what} cerró la transacción: no se registra';
  END IF;
END $transaccion$;`

/** Aplica y registra en una sola transacción: o quedan las dos cosas, o ninguna. */
export function buildTransaction(migrations: MigrationFile[], before = ''): string {
  const steps = migrations.map(m => {
    assertTransactional(m)
    return `-- ${m.file}
DO $registro$ BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '${m.version}') THEN
      RAISE EXCEPTION 'La migración ${m.version} ya está registrada';
    END IF;
  END IF;
END $registro$;

${m.sql.trim()}

${assertSameXact(`La migración ${m.version}`)}
INSERT INTO supabase_migrations.schema_migrations (version, name, sha256, origin)
VALUES ('${m.version}', '${m.name}', '${m.sha256}', 'aplicada');
`
  })
  return ['BEGIN;', "SELECT pg_advisory_xact_lock(hashtext('faro_migraciones'));", REMEMBER_XACT, '', ...steps, before, 'COMMIT;', ''].join('\n')
}

/** Origen de las anteriores al registro: no se sabe cuándo se aplicaron, ni se certifica que estén. */
export const INHERITED = 'heredada, sin verificar'

/** Anota migraciones anteriores al registro. No las ejecuta ni las comprueba. */
export function buildBackfill(migrations: MigrationFile[]): string {
  return `INSERT INTO supabase_migrations.schema_migrations (version, name, sha256, applied_at, origin) VALUES
${migrations.map(m => `  ('${m.version}', '${m.name}', '${m.sha256}', NULL, '${INHERITED}')`).join(',\n')}
ON CONFLICT (version) DO UPDATE SET
  name = EXCLUDED.name, sha256 = EXCLUDED.sha256, origin = EXCLUDED.origin
  WHERE schema_migrations.sha256 IS NULL;`
}
