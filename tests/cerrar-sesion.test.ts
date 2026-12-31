// Cerrar sesión, con el cliente real de Supabase y su guardado real en cookies.
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOSED_SESSION_COOKIE, isClosedSession, rememberClosed, withoutClosedSession } from '@/lib/closed-session'

vi.mock('@/lib/env', () => ({ env: { supabaseUrl: 'https://prueba.supabase.co', supabaseAnonKey: 'anon' } }));
// Cada pestaña tiene su propio cliente: la librería guarda uno solo por proceso.
vi.mock('@supabase/ssr', async original => {
  const ssr = await original<typeof import('@supabase/ssr')>()
  return { ...ssr, createBrowserClient: (url: string, key: string, options: object) => ssr.createBrowserClient(url, key, { ...options, isSingleton: false }) }
});
// Cada pestaña tiene su propio turno: el de la librería es uno por proceso y acá las uniría.
vi.mock('@supabase/auth-js', () => ({ processLock: (_: string, __: number, fn: () => Promise<unknown>) => fn() }));

type Answer = (url: string) => Promise<Response>
const fetchMock = vi.fn<Answer>()
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
const USER = { id: 'u1', aud: 'authenticated', email: 'a@faropulse.test', app_metadata: {}, user_metadata: { relleno: 'ñ'.repeat(4000) }, created_at: '' }
const sessionFor = (seconds: number, id = 's1') => {
  const exp = Math.floor(Date.now() / 1000) + seconds
  return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', exp, session_id: id })}.${b64('x')}`, refresh_token: `r-${id}`, token_type: 'bearer', expires_in: seconds, expires_at: exp, user: USER }
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const authCookies = () => document.cookie.split('; ').filter(c => c.startsWith('sb-'))
const deferred = () => { let answer!: (r: Response) => void; const response = new Promise<Response>(r => { answer = r }); return { response, answer } }

/** Una pestaña: su propio cliente, con las cookies del navegador en común. */
async function openTab() {
  vi.resetModules()
  const { getSupabase } = await import('@/lib/supabase')
  const { closeSession } = await import('@/lib/session')
  const events: string[] = []
  const { auth } = getSupabase()
  await auth.stopAutoRefresh()
  auth.onAuthStateChange((event: string) => { events.push(event) })
  await vi.waitFor(() => expect(events).toContain('INITIAL_SESSION'))
  events.length = 0
  return { auth, closeSession, events }
}
type Tab = Awaited<ReturnType<typeof openTab>>

async function enter(tab: Tab, seconds = 3600, id = 's1') {
  fetchMock.mockImplementation(async () => json(200, sessionFor(seconds, id)))
  expect((await tab.auth.signInWithPassword({ email: 'a', password: 'b' })).error).toBeNull()
  expect(authCookies().length).toBeGreaterThan(1)
  tab.events.length = 0
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const c of document.cookie.split('; ')) document.cookie = `${c.split('=')[0]}=; path=/; max-age=0`
  document.cookie = 'faro_otra=1; path=/'
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); fetchMock.mockReset() })

/** Ni guardada, ni recuperable por alguien que abre la app de nuevo. */
async function expectClosed() {
  expect(document.cookie).toContain('faro_otra=1')
  fetchMock.mockImplementation(async () => json(200, sessionFor(3600)))
  const later = await openTab()
  expect((await later.auth.getSession()).data.session).toBeNull()
  expect(authCookies()).toEqual([])
}

const SERVER_ANSWERS: [string, () => Promise<Response>][] = [
  ['el servidor confirma', async () => new Response(null, { status: 204 })],
  ['no hay red', async () => { throw new TypeError('Failed to fetch') }],
  ['el servidor responde 503', async () => json(503, { message: 'caído' })],
  ['el servidor responde 429', async () => json(429, { message: 'despacio' })],
]

it.each(SERVER_ANSWERS)('si %s, la sesión no queda en el navegador', async (_, answer) => {
  const tab = await openTab()
  await enter(tab)
  fetchMock.mockImplementation(answer)
  await tab.closeSession()
  expect(authCookies()).toEqual([])
  expect(tab.events).toEqual(['SIGNED_OUT'])
  await expectClosed()
})

it('con la sesión por vencer y sin red, también cierra', async () => {
  const tab = await openTab()
  await enter(tab, 10)
  fetchMock.mockImplementation(async () => { throw new TypeError('Failed to fetch') })
  vi.useFakeTimers()
  const done = tab.closeSession()
  await vi.advanceTimersByTimeAsync(60_000)
  await done
  vi.useRealTimers()
  await expectClosed()
})

it('si el servidor no contesta, a los 5 segundos la borra igual', async () => {
  const tab = await openTab()
  await enter(tab)
  fetchMock.mockImplementation(() => new Promise(() => {}))
  vi.useFakeTimers()
  const done = tab.closeSession()
  await vi.advanceTimersByTimeAsync(4_900)
  expect(authCookies().length).toBeGreaterThan(1)
  await vi.advanceTimersByTimeAsync(200)
  await done
  expect(authCookies()).toEqual([])
  vi.useRealTimers()
  await expectClosed()
})

describe('una renovación que ya estaba en camino no la trae de vuelta', () => {
  it.each([...SERVER_ANSWERS, ['el servidor no contesta', () => new Promise<Response>(() => {})] as [string, () => Promise<Response>]])(
    'desde otra pestaña, si %s', async (when, answer) => {
      const tab = await openTab()
      await enter(tab)
      const other = await openTab()
      const renewal = deferred()
      fetchMock.mockImplementation(url => url.includes('/token') ? renewal.response : answer())
      const pending = other.auth.refreshSession()
      await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.includes('grant_type=refresh_token'))).toBe(true))

      vi.useFakeTimers()
      const done = tab.closeSession()
      await vi.advanceTimersByTimeAsync(5_100)
      await done
      vi.useRealTimers()

      renewal.answer(json(200, sessionFor(3600)))
      await pending
      expect((await other.auth.getSession()).data.session).toBeNull()
      // Sin respuesta, esta pestaña ya se recargó: la abre expectClosed.
      if (when !== 'el servidor no contesta') expect((await tab.auth.getSession()).data.session).toBeNull()
      await expectClosed()
    })

  it('desde el servidor, que la escribe directo en las cookies', async () => {
    const tab = await openTab()
    await enter(tab)
    const saved = document.cookie.split('; ').filter(c => c.startsWith('sb-'))
    fetchMock.mockImplementation(async () => json(503, {}))
    await tab.closeSession()
    for (const c of saved) document.cookie = `${c}; path=/`
    expect((await tab.auth.getSession()).data.session).toBeNull()
    await expectClosed()
  })
})

it('una renovación de la primera sesión no vuelve después de cerrar también la segunda', async () => {
  const tab = await openTab()
  await enter(tab)
  const other = await openTab()
  const renewal = deferred()
  const offline: Answer = url => url.includes('grant_type=refresh_token') ? renewal.response : Promise.reject(new TypeError('Failed to fetch'))
  fetchMock.mockImplementation(offline)
  const pending = other.auth.refreshSession()
  await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.includes('grant_type=refresh_token'))).toBe(true))
  await tab.closeSession()
  await enter(tab, 3600, 's2')
  fetchMock.mockImplementation(offline)
  await tab.closeSession()
  renewal.answer(json(200, sessionFor(3600)))
  await pending
  expect((await other.auth.getSession()).data.session).toBeNull()
  expect((await tab.auth.getSession()).data.session).toBeNull()
  await expectClosed()
})

it('recuerda las últimas 20 sesiones cerradas, sin repetir', () => {
  let value = ''
  for (let i = 0; i < 25; i++) value = rememberClosed([{ name: CLOSED_SESSION_COOKIE, value }], `s${i}`)
  value = rememberClosed([{ name: CLOSED_SESSION_COOKIE, value }], 's24')
  const cookies = [{ name: CLOSED_SESSION_COOKIE, value }]
  expect(value.split('.')).toHaveLength(20)
  expect(['s5', 's24', 's4', 's25'].map(id => isClosedSession(cookies, sessionFor(1, id).access_token))).toEqual([true, true, false, false])
})

it('después de cerrar se puede volver a entrar', async () => {
  const tab = await openTab()
  await enter(tab)
  fetchMock.mockImplementation(async () => json(503, {}))
  await tab.closeSession()
  await enter(tab, 3600, 's2')
  expect((await tab.auth.getSession()).data.session?.refresh_token).toBe('r-s2')
  const later = await openTab()
  expect((await later.auth.getSession()).data.session?.refresh_token).toBe('r-s2')
})

describe('el servidor tampoco acepta una sesión cerrada', () => {
  const cookiesOf = (id: string) => `sb-prueba-auth-token=base64-${b64(sessionFor(3600, id))}`
  const visit = async (cookie: string) => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://prueba.supabase.co')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon')
    fetchMock.mockImplementation(async () => json(200, USER))
    const { proxy } = await import('@/proxy')
    const { requireUser } = await import('@/lib/api-auth')
    const request = (path: string) => new NextRequest(`https://faro.test${path}`, { headers: { cookie } })
    const page = await proxy(request('/role-select'))
    const api = await requireUser(request('/api/pnl'))
    vi.unstubAllEnvs()
    return { page: page.headers.get('location'), api: api instanceof Response ? api.status : api.userId }
  }
  it('la cerrada va a /login y la API responde 401', async () => {
    expect(await visit(`${cookiesOf('s1')}; ${CLOSED_SESSION_COOKIE}=s1.s2`)).toEqual({ page: 'https://faro.test/login', api: 401 })
  })
  it('una nueva entra, aunque haya otra cerrada', async () => {
    expect(await visit(`${cookiesOf('s2')}; ${CLOSED_SESSION_COOKIE}=s1`)).toEqual({ page: null, api: 'u1' })
  })
})

it('sin una sesión cerrada, o si no se puede leer, no toca las cookies', () => {
  const cookies = [{ name: 'sb-prueba-auth-token', value: 'roto' }, { name: 'otra', value: '1' }]
  expect(withoutClosedSession(cookies)).toEqual(cookies)
  const withClosed = [...cookies, { name: CLOSED_SESSION_COOKIE, value: 's1' }]
  expect(withoutClosedSession(withClosed)).toEqual(withClosed)
})
