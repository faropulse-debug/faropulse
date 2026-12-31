// Cerrar sesión, con el cliente real de Supabase y su guardado real en cookies.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const reloadAt = vi.hoisted(() => vi.fn())
vi.mock('@/lib/navigate', () => ({ reloadAt }));
vi.mock('@/lib/env', () => ({ env: { supabaseUrl: 'https://prueba.supabase.co', supabaseAnonKey: 'anon' } }));
// Cada carga de la página tiene su propio cliente: la librería guarda uno solo por proceso.
vi.mock('@supabase/ssr', async original => {
  const ssr = await original<typeof import('@supabase/ssr')>()
  return { ...ssr, createBrowserClient: (url: string, key: string, options: object) => ssr.createBrowserClient(url, key, { ...options, isSingleton: false }) }
});
// Su turno también es uno por proceso: acá un caso sin respuesta frenaría a los siguientes.
vi.mock('@supabase/auth-js', () => ({ processLock: (_: string, __: number, fn: () => Promise<unknown>) => fn() }));

const fetchMock = vi.fn<(url: string) => Promise<Response>>()
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
// Grande a propósito: la sesión se guarda partida en varias cookies.
const USER = { id: 'u1', aud: 'authenticated', email: 'a@faropulse.test', app_metadata: {}, user_metadata: { relleno: 'ñ'.repeat(4000) }, created_at: '' }
const sessionFor = (id: string, seconds: number) => {
  const exp = Math.floor(Date.now() / 1000) + seconds
  return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', exp, session_id: id })}.${b64('x')}`, refresh_token: `r-${id}`, token_type: 'bearer', expires_in: seconds, expires_at: exp, user: USER }
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const authCookies = () => document.cookie.split('; ').filter(c => c.startsWith('sb-'))

/** Abre la app de nuevo, como después de recargar. */
async function openPage() {
  vi.resetModules()
  const { getSupabase } = await import('@/lib/supabase')
  const { closeSession } = await import('@/lib/session')
  const { auth } = getSupabase()
  await auth.stopAutoRefresh()
  return { auth, closeSession }
}
async function enter(auth: Awaited<ReturnType<typeof openPage>>['auth'], id: string, seconds = 3600) {
  fetchMock.mockImplementation(async () => json(200, sessionFor(id, seconds)))
  expect((await auth.signInWithPassword({ email: 'a', password: 'b' })).error).toBeNull()
  expect(authCookies().length).toBeGreaterThan(1)
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const c of document.cookie.split('; ')) document.cookie = `${c.split('=')[0]}=; path=/; max-age=0`
  document.cookie = 'faro_otra=1; path=/'
  reloadAt.mockClear()
})
afterEach(() => { window.dispatchEvent(new Event('pagehide')); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); fetchMock.mockReset() })

it.each<[string, () => Promise<Response>, number]>([
  ['el servidor confirma', async () => new Response(null, { status: 204 }), 3600],
  ['no hay red', async () => { throw new TypeError('Failed to fetch') }, 3600],
  ['el servidor responde 503', async () => json(503, { message: 'caído' }), 3600],
  ['el servidor no contesta', () => new Promise(() => {}), 3600],
  ['no hay red y la sesión estaba por vencer', async () => { throw new TypeError('Failed to fetch') }, 10],
])('si %s: borra la sesión, recarga en el ingreso y se puede volver a entrar enseguida', async (_, answer, seconds) => {
  const page = await openPage()
  await enter(page.auth, 's1', seconds)
  fetchMock.mockImplementation(answer)
  vi.useFakeTimers()
  // El aviso a las otras ventanas sale con la sesión ya borrada: al recargar no la encuentran.
  let cookiesAtNotice: string[] | null = null
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(key => { if (key === 'faro-sesion-cerrada') cookiesAtNotice = authCookies() })
  const done = page.closeSession()
  await vi.advanceTimersByTimeAsync(5_000)
  await done
  vi.useRealTimers()

  expect(authCookies()).toEqual([])
  expect(document.cookie).toContain('faro_otra=1')
  expect(cookiesAtNotice).toEqual([])
  expect(reloadAt).toHaveBeenCalledExactlyOnceWith('/login')

  window.dispatchEvent(new Event('pagehide'))
  const next = await openPage()
  expect((await next.auth.getSession()).data.session).toBeNull()
  await enter(next.auth, 's2')
  expect((await next.auth.getSession()).data.session?.refresh_token).toBe('r-s2')
})

it('lo que la página escriba antes de irse no queda guardado', async () => {
  const page = await openPage()
  await enter(page.auth, 's1')
  const saved = authCookies()
  fetchMock.mockImplementation(async () => json(503, {}))
  await page.closeSession()
  for (const c of saved) document.cookie = `${c}; path=/`
  window.dispatchEvent(new Event('pagehide'))
  expect(authCookies()).toEqual([])
})

it('después de cambiar la contraseña vuelve al ingreso con su aviso', async () => {
  const page = await openPage()
  await enter(page.auth, 's1')
  fetchMock.mockImplementation(async () => new Response(null, { status: 204 }))
  await page.closeSession('/login?reset=success')
  expect(reloadAt).toHaveBeenCalledExactlyOnceWith('/login?reset=success')
})
