import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertStagingEnvironment } from '../scripts/assert-stg'

const STG = 'https://egjxyskqhnmuqwkrbshu.supabase.co'
const PROD = 'https://lahnngwyfbejgesulafr.supabase.co'
const REF = 'egjxyskqhnmuqwkrbshu'

function run(url: string | undefined) {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', url)
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  // process.exit no puede volver: si volviera, el guardrail seguiría de largo.
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => {
    throw new Error('exit')
  }) as never)
  let aborted = false
  try {
    assertStagingEnvironment()
  } catch (err) {
    if ((err as Error).message !== 'exit') throw err
    aborted = true
  }
  return { aborted, code: exit.mock.calls[0]?.[0], message: String(error.mock.calls[0]?.[0] ?? '') }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('assertStagingEnvironment', () => {
  it.each([
    ['STG', STG],
    ['STG con barra final', `${STG}/`],
  ])('pasa: %s', (_name, url) => {
    expect(run(url).aborted).toBe(false)
  })

  it.each([
    ['PROD', PROD],
    ['PROD con el ref de STG en un parámetro', `${PROD}/?ref=${REF}`],
    ['PROD con el ref de STG en la ruta', `${PROD}/${REF}`],
    ['PROD con el host de STG como usuario', `https://${REF}.supabase.co@lahnngwyfbejgesulafr.supabase.co`],
    ['host que empieza igual que STG', `${STG}.example.com`],
    ['host que termina igual que STG', `https://x${REF}.supabase.co`],
    ['STG sin https', `http://${REF}.supabase.co`],
    ['texto que no es una URL', REF],
    ['variable vacía', ''],
    ['variable ausente', undefined],
  ])('aborta con exit 1: %s', (_name, url) => {
    const { aborted, code } = run(url)
    expect(aborted).toBe(true)
    expect(code).toBe(1)
  })

  it('el mensaje de error muestra solo el host', () => {
    const { message } = run(`${PROD}/?apikey=no-se-imprime`)
    expect(message).toContain('lahnngwyfbejgesulafr.supabase.co')
    expect(message).not.toContain('no-se-imprime')
  })
})
