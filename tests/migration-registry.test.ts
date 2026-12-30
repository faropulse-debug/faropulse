// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildBackfill, buildTransaction, compareRegistry, readMigrations, sha256, type MigrationFile } from '@/scripts/lib/migration-registry'

const file = (version: string, sql: string): MigrationFile =>
  ({ version, name: `m${version}`, file: `${version}_m${version}.sql`, sql, sha256: sha256(sql) })
const A = file('1', 'SELECT 1;'), B = file('2', 'SELECT 2;')

describe('S2-5 · registro de migraciones', () => {
  it('distingue pendientes, alteradas y las que no están en la rama', () => {
    const status = compareRegistry([A, B], [
      { version: '1', sha256: 'otro', origin: 'aplicada' },
      { version: '9', sha256: null, origin: null },
    ])
    expect(status).toEqual({ pending: [B], altered: [A], unknown: ['9'] })
  })

  it('una fila sin huella o con la misma huella no figura como alterada', () => {
    const rows = [{ version: '1', sha256: null, origin: null }, { version: '2', sha256: B.sha256, origin: 'aplicada' }]
    expect(compareRegistry([A, B], rows)).toEqual({ pending: [], altered: [], unknown: [] })
  })

  it('la huella no depende de los saltos de línea, y sí del contenido', () => {
    expect(sha256('a\r\nb')).toBe(sha256('a\nb'))
    expect(sha256('a\nb')).not.toBe(sha256('a\nc'))
  })

  it('aplica y registra dentro de la misma transacción', () => {
    const sql = buildTransaction([A, B])
    const at = (text: string) => { expect(sql.split(text)).toHaveLength(2); return sql.indexOf(text) }
    const order = [at('BEGIN;\nSELECT pg_adv'), at(A.sql), at(`VALUES ('1'`), at(B.sql), at(`VALUES ('2'`), at('\nCOMMIT;')]
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it.each(['COMMIT;', 'begin;', 'ROLLBACK;', 'COMMIT WORK;', 'END TRANSACTION;', 'end;', 'ABORT;', 'START TRANSACTION;',
    'SELECT 1; COMMIT;', "SELECT 'x'; /* y */ COMMIT AND CHAIN;",
    'SELECT 1; /* externo /* interno */ fin */ COMMIT;', 'SELECT 1; /* externo /* interno */ fin */ END TRANSACTION;',
    "SELECT '/*'; COMMIT; SELECT '*/';", "/* ' */ COMMIT; /* ' */", 'SELECT 1; COMMIT', 'CREATE INDEX CONCURRENTLY i ON t (c);'])(
    'rechaza una migración con "%s"', sql => expect(() => buildTransaction([file('3', sql)])).toThrow(/propia transacción/))

  it.each(['DO $$ BEGIN PERFORM 1; END $$;', "SELECT 'a; COMMIT;';", '-- COMMIT;\nSELECT 1;', '/* a /* b */ ; COMMIT; */ SELECT 1;', 'SELECT CASE WHEN true THEN 1 END;'])(
    'acepta "%s"', sql => expect(() => buildTransaction([file('3', sql)])).not.toThrow())

  it('recuerda la transacción al empezar y la compara antes de registrar cada una', () => {
    const sql = buildTransaction([A, B])
    const parts = ["set_config('faro.transaccion'", A.sql, "La migración 1 cerró", "VALUES ('1'", B.sql, "La migración 2 cerró", "VALUES ('2'"]
    const order = parts.map(p => { expect(sql.split(p)).toHaveLength(2); return sql.indexOf(p) })
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('lo anterior al registro queda como heredado, sin verificar y sin fecha', () => {
    expect(buildBackfill([A])).toContain(`('1', 'm1', '${A.sha256}', NULL, 'heredada, sin verificar')`)
  })

  it('todas las migraciones del repo tienen versión única y se pueden registrar', () => {
    const files = readMigrations()
    expect(new Set(files.map(f => f.version)).size).toBe(files.length)
    expect(() => buildTransaction(files)).not.toThrow()
  })
})
