import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

it('solo publicar.yml usa el environment y las claves de escritura', () => {
  const dir = '.github/workflows'
  const usan = fs.readdirSync(dir).filter(f => /produccion-escritura|ESCRITURA_DB_|PUBLICAR_LLAVE/i.test(fs.readFileSync(path.join(dir, f), 'utf8')))
  expect(usan).toEqual(['publicar.yml'])
})

// Usa git de verdad, con un repo local en lugar de GitHub.
describe('avanzar.sh', () => {
  let dir: string, repo: string, destino: string
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], { encoding: 'utf8' }).trim()
  const commit = (texto: string) => { fs.writeFileSync(path.join(repo, 'a.txt'), texto); git('add', '-A'); git('commit', '-qm', texto); return git('rev-parse', 'HEAD') }
  const avanzar = (sha: string) => execFileSync('bash', [path.resolve('publicacion/avanzar.sh')], { cwd: repo, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, DESTINO: destino, GITHUB_SHA: sha, PUBLICAR_LLAVE: '' } })
  const produccion = () => { git('fetch', '-q', destino, 'refs/heads/produccion'); return git('rev-parse', 'FETCH_HEAD') }
  const arbol = (sha: string) => git('rev-parse', `${sha}^{tree}`)
  let uno: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publicar-')); repo = path.join(dir, 'repo'); destino = path.join(dir, 'destino.git')
    execFileSync('git', ['init', '-q', '--bare', destino]); execFileSync('git', ['init', '-q', '-b', 'main', repo])
    uno = commit('uno'); git('push', '-q', destino, `${uno}:refs/heads/produccion`)
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('publica el contenido exacto, y repetir vuelve a disparar el despliegue', () => {
    const dos = commit('dos')
    avanzar(dos); const primera = produccion()
    git('checkout', '-q', 'main'); avanzar(dos); const segunda = produccion()
    expect([arbol(primera), arbol(segunda)]).toEqual([arbol(dos), arbol(dos)])
    expect(segunda).not.toBe(primera)
    expect(git('rev-parse', `${segunda}^1`)).toBe(primera)
    expect(git('rev-parse', 'HEAD')).toBe(segunda)
  })

  it('la primera publicación puede ser del mismo commit con el que se creó la rama', () => {
    avanzar(uno); const primera = produccion()
    expect(primera).not.toBe(uno)
    git('checkout', '-q', 'main'); avanzar(uno)
    expect(produccion()).not.toBe(primera)
    git('checkout', '-q', 'main'); const dos = commit('dos')
    avanzar(dos)
    expect(arbol(produccion())).toBe(arbol(dos))
    expect(() => avanzar(uno)).toThrow()
  })

  it('no vuelve a un commit anterior', () => {
    avanzar(commit('dos')); const antes = produccion()
    // El motivo sale por la salida normal, que es donde GitHub lee "::error::".
    expect(() => avanzar(uno)).toThrow(expect.objectContaining({ status: 1, stdout: expect.stringContaining('más nuevo') }))
    expect(produccion()).toBe(antes)
  })
})
