// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildHistory, readMarkers } from '@/scripts/lib/migration-history'
import { sha256, type MigrationFile } from '@/scripts/lib/migration-registry'

const file = (version: string, sql: string): MigrationFile =>
  ({ version, name: `m${version}`, file: `${version}_m${version}.sql`, sql, sha256: sha256(sql) })

describe('S2-5 · historial de un ambiente que ya tenía migraciones', () => {
  it('reconoce los objetos que crea una migración', () => {
    const sql = `-- CREATE TABLE no_cuenta (x int);
      CREATE TABLE IF NOT EXISTS public.t (id int);
      ALTER TABLE public.t ADD COLUMN IF NOT EXISTS a int, ADD CONSTRAINT t_check CHECK (a > 0);
      CREATE UNIQUE INDEX t_idx ON t (a);
      CREATE OR REPLACE FUNCTION public.f() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
      CREATE POLICY "members can select" ON public.t FOR SELECT USING (true);
      CREATE TRIGGER t_trg BEFORE INSERT ON t FOR EACH ROW EXECUTE FUNCTION g();`
    expect(readMarkers([file('1', sql)]).map(m => `${m.kind} ${m.name}`).sort()).toEqual([
      'column t.a', 'constraint t_check', 'function f', 'index t_idx', 'policy t.members can select', 'table t', 'trigger t_trg',
    ])
  })

  it('comprueba el contenido de cada función contra la última migración que la define', () => {
    const files = [file('1', ''), file('2', '')]
    const sql = buildHistory(files, [
      { version: '1', kind: 'function', name: 'f', exists: true },
      { version: '2', kind: 'function', name: 'f', exists: true },
    ], [{ signature: 'f(p integer)', hash: 'abc' }, { signature: 'ajena()', hash: 'def' }])
    expect(sql).toContain("('2', 'f(p integer)', 'abc')")
    expect(sql).not.toContain("('1', 'f(p integer)'")
    expect(sql).not.toContain('ajena()')
  })

  it('no da por buena una migración que no se puede comprobar', () => {
    const sql = buildHistory([file('1', 'SELECT 1;')], [{ version: '0', kind: 'table', name: 't', exists: true }], [])
    expect(sql).toContain("SELECT '1', 'no tiene un objeto para comprobar'")
  })
})
