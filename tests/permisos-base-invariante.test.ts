// Corre siempre, sin DB: mira la última definición en supabase/migrations/.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { TABS } from '@/app/dashboard/owner/v2/page'

const DIR = path.join(process.cwd(), 'supabase', 'migrations')
const SQL = fs.readdirSync(DIR).filter(f => f.endsWith('.sql')).sort()
  .map(f => fs.readFileSync(path.join(DIR, f), 'utf8').replace(/--[^\n]*/g, ''))
  .join('\n')

/** Última definición de cada función, por nombre. */
function functions(): Record<string, string> {
  const defs: Record<string, string> = {}
  const re = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?(\w+)[\s\S]*?\bAS\s+(\$\w*\$)([\s\S]*?)\2/gi
  for (const m of SQL.matchAll(re)) defs[m[1]] = m[3]
  return defs
}

describe('Invariante: permisos de lectura y escritura en la base', () => {
  it('user_can_read_financials permite los mismos roles que la pestaña P&L', () => {
    const list = functions().user_can_read_financials.match(/role\s+IN\s*\(([^)]*)\)/i)![1]
    const roles = [...list.matchAll(/'(\w+)'/g)].map(m => m[1])
    expect(roles.sort()).toEqual([...TABS.find(t => t.key === 'pnl')!.allowedRoles].sort())
  })

  it('toda función que lee financial_results usa user_can_read_financials', () => {
    // Insertar o borrar no es leer.
    const reads = (body: string) => /\bfinancial_results\b/.test(body.replace(/\b(INSERT\s+INTO|DELETE\s+FROM)\s+(public\.)?financial_results\b/gi, ''))
    const readers = Object.entries(functions()).filter(([, body]) => reads(body))
    expect(readers.map(([name]) => name)).toContain('get_financial_results')
    for (const [name, body] of readers) expect(body, name).toContain('user_can_read_financials(')
  })

  it('la última policy de lectura de financial_results usa user_can_read_financials', () => {
    const policies = [...SQL.matchAll(/CREATE\s+POLICY\s+[^;]*?\bON\s+(?:public\.)?financial_results\b[^;]*?FOR\s+SELECT[^;]*;/gi)]
    expect(policies.at(-1)?.[0]).toContain('user_can_read_financials(location_id)')
  })
})
