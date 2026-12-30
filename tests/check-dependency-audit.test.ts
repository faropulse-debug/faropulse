// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPT = resolve(process.cwd(), 'scripts/check-dependency-audit.mjs')
let dir: string

beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'dep-audit-')) })
afterAll(() => { rmSync(dir, { recursive: true, force: true }) })

function report(...vulns: [name: string, severity: string][]) {
  return {
    auditReportVersion: 2,
    vulnerabilities: Object.fromEntries(vulns.map(([name, severity]) => [name, { name, severity }])),
    metadata: { vulnerabilities: { total: vulns.length } },
  }
}

/** Un string se escribe tal cual; lo demás, como JSON. */
function run(before: unknown, after: unknown) {
  const paths = [before, after].map((content, i) => {
    const path = join(dir, `${i}.json`)
    writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content))
    return path
  })
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...paths], { encoding: 'utf8' })
  return { status, stdout, stderr }
}

// Salidas reales de `npm audit --json` cuando no puede auditar.
const REGISTRY_ERROR = {
  message: 'request to http://127.0.0.1:9/-/npm/v1/security/audits/quick failed, reason: connect ECONNREFUSED 127.0.0.1:9',
  error: { summary: '', detail: '' },
}
const NO_LOCKFILE = {
  error: { code: 'ENOLOCK', summary: 'This command requires an existing lockfile.', detail: '' },
}

describe('check-dependency-audit', () => {
  it('pasa sin vulnerabilidades', () => {
    expect(run(report(), report()).status).toBe(0)
  })

  it('pasa e informa lo que `npm audit fix` no resuelve', () => {
    const same = report(['sin-fix', 'high'])
    const { status, stdout } = run(same, same)
    expect(status).toBe(0)
    expect(stdout).toContain('sin-fix (high)')
  })

  it('falla con exit 1 si `npm audit fix` resolvería algo', () => {
    const { status, stdout } = run(report(['con-fix', 'critical']), report())
    expect(status).toBe(1)
    expect(stdout).toContain('con-fix (critical)')
  })

  it.each([
    ['error de registry', REGISTRY_ERROR, 'ECONNREFUSED'],
    ['error sin lockfile', NO_LOCKFILE, 'requires an existing lockfile'],
    ['objeto vacío', {}, 'formato esperado'],
    ['null', null, 'formato esperado'],
    ['vulnerabilities con otro tipo', { ...report(), vulnerabilities: [] }, 'formato esperado'],
    ['sin metadata', { vulnerabilities: {} }, 'formato esperado'],
    ['archivo vacío', '', 'no se pudo leer como JSON'],
  ])('falla con exit 2 y mensaje claro: %s', (_name, bad, message) => {
    for (const [before, after] of [[bad, report()], [report(), bad], [bad, bad]]) {
      const { status, stderr } = run(before, after)
      expect(status).toBe(2)
      expect(stderr).toContain('La auditoría no se pudo evaluar')
      expect(stderr).toContain(message)
    }
  })
})
