// @vitest-environment node
// Corre el script real con un HOME de mentira: repos locales y codex/gh simulados.
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(process.cwd(), 'scripts/check-agentes.sh')
const SECRET = 'valor-que-no-se-imprime'
const CLONES = ['faro-cc', 'faro-codex', 'faro-ag']
let home: string
let env: NodeJS.ProcessEnv

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, stdio: 'pipe' }).toString().trim()
const clone = (name: string) => join(home, name)

function command(path: string, exitCode: number) {
  writeFileSync(path, `#!/bin/sh\nexit ${exitCode}\n`)
  chmodSync(path, 0o755)
}

function commit(dir: string) {
  git(dir, '-c', 'user.name=qa', '-c', 'user.email=qa@faropulse.test', 'commit', '-q', '--allow-empty', '-m', 'x')
}

function check() {
  const { status, stdout, stderr } = spawnSync('bash', [SCRIPT], { env, encoding: 'utf8' })
  expect(stdout + stderr).not.toContain(SECRET)
  return { status, stdout }
}

describe.skipIf(process.platform === 'win32')('check-agentes.sh', () => {
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'check-agentes-'))
    const bin = join(home, 'bin')
    const npmBin = join(home, '.npm-global', 'bin')
    mkdirSync(bin)
    mkdirSync(npmBin, { recursive: true })
    env = {
      ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin`,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    }
    for (const key of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|AUTHOR|COMMITTER)/.test(key)) delete env[key]
    command(join(bin, 'gh'), 0)
    command(join(npmBin, 'codex'), 0)

    const origin = join(home, 'origin')
    git(home, 'init', '-q', '-b', 'develop', origin)
    writeFileSync(join(origin, '.gitignore'), '.env*\n')
    git(origin, 'add', '.')
    commit(origin)
    for (const name of CLONES) {
      git(home, 'clone', '-q', origin, clone(name))
      git(clone(name), 'config', 'user.name', 'qa')
      git(clone(name), 'config', 'user.email', 'qa@faropulse.test')
      for (const file of ['.env.local', '.env.stg-test-users']) writeFileSync(join(clone(name), file), `K=${SECRET}\n`)
    }
    writeFileSync(join(clone('faro-cc'), '.env.staging'), `K=${SECRET}\n`)
  })

  afterEach(() => rmSync(home, { recursive: true, force: true }))

  it('sale en verde con todo en orden', () => {
    const { status, stdout } = check()
    expect(stdout).toContain('Todo listo')
    expect(status).toBe(0)
  })

  it.each<[string, () => void, string]>([
    ['codex sin instalar', () => rmSync(join(home, '.npm-global'), { recursive: true }), 'codex no está instalado'],
    ['codex sin sesión', () => command(join(home, '.npm-global/bin/codex'), 1), 'codex no tiene sesión'],
    ['gh sin sesión', () => command(join(home, 'bin/gh'), 1), 'gh no tiene sesión'],
    ['un clon que falta', () => rmSync(clone('faro-ag'), { recursive: true }), 'no existe o no es un repo'],
    ['archivos sin commitear', () => writeFileSync(join(clone('faro-ag'), 'x'), ''), '1 archivo(s) sin commitear'],
    ['commits sin pushear', () => commit(clone('faro-ag')), 'hay commits sin pushear'],
    ['git status falla', () => writeFileSync(join(clone('faro-ag'), '.git/index'), 'roto'), 'git status falla'],
    ['git log falla', () => git(clone('faro-ag'), 'symbolic-ref', 'HEAD', 'refs/heads/no-existe'), 'git log falla'],
    ['develop avanzó', () => commit(join(home, 'origin')), 'no incluye la punta de develop'],
    ['origin inaccesible', () => rmSync(join(home, 'origin'), { recursive: true }), 'no se pudo consultar origin'],
    ['sin identidad', () => git(clone('faro-ag'), 'config', '--unset', 'user.email'), 'sin identidad de git'],
    ['falta un .env', () => rmSync(join(clone('faro-ag'), '.env.stg-test-users')), 'falta .env.stg-test-users'],
    ['un .env vacío', () => writeFileSync(join(clone('faro-cc'), '.env.staging'), ''), 'falta .env.staging'],
  ])('sale en rojo y dice cómo se arregla: %s', (_name, breakIt, message) => {
    breakIt()
    const { status, stdout } = check()
    expect(status).toBe(1)
    expect(stdout).toContain(message)
    expect(stdout).toContain('Arreglo: ')
  })

  it('no modifica los clones', () => {
    commit(join(home, 'origin'))
    // Con otra fecha en un archivo, un git status común reescribe el índice.
    for (const c of CLONES) utimesSync(join(clone(c), '.gitignore'), 1, 1)
    const state = () => CLONES.map(c => [
      readFileSync(join(clone(c), '.git/index'), 'hex'),
      git(clone(c), 'for-each-ref'), git(clone(c), 'rev-parse', 'HEAD'),
    ])
    const before = state()
    check()
    expect(state()).toEqual(before)
  })
})
