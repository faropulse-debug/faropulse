// Cerrar sesión, con el cliente real de Supabase y su guardado real en cookies.
import { createBrowserClient } from '@supabase/ssr'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { closeSession } from '@/lib/session'

const URL_ = 'https://prueba.supabase.co'
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
let client: ReturnType<typeof createBrowserClient>
vi.mock('@/lib/supabase', () => ({ getSupabase: () => client }));

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
const USER = { id: 'u1', aud: 'authenticated', email: 'a@faropulse.test', app_metadata: {}, user_metadata: { relleno: 'x'.repeat(4000) }, created_at: '' }
const sessionFor = (seconds: number) => {
  const exp = Math.floor(Date.now() / 1000) + seconds
  return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', exp })}.${b64('x')}`, refresh_token: 'r1', token_type: 'bearer', expires_in: seconds, expires_at: exp, user: USER }
}
const authCookies = () => document.cookie.split('; ').filter(c => c.startsWith('sb-'))
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const events: string[] = []

/** Entra con una sesión que vence en `seconds` y queda guardada, partida en varias cookies. */
async function enter(seconds = 3600) {
  fetchMock.mockImplementation(async () => json(200, sessionFor(seconds)))
  client = createBrowserClient(URL_, 'anon', { isSingleton: false, global: { fetch: fetchMock as unknown as typeof fetch }, auth: { autoRefreshToken: false } })
  client.auth.onAuthStateChange((event: string) => { events.push(event) })
  const { error } = await client.auth.signInWithPassword({ email: 'a', password: 'b' })
  expect(error).toBeNull()
  expect(authCookies().length).toBeGreaterThan(1)
  await vi.waitFor(() => expect(events).toContain('INITIAL_SESSION'))
  events.length = 0
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  document.cookie = 'faro_otra=1; path=/'
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); fetchMock.mockReset() })

const expectClosed = async () => {
  expect(authCookies()).toEqual([])
  expect(document.cookie).toContain('faro_otra=1')
  expect((await client.auth.getSession()).data.session).toBeNull()
}

it('si el servidor confirma, cierra como siempre', async () => {
  await enter()
  fetchMock.mockImplementation(async () => new Response(null, { status: 204 }))
  await closeSession()
  await expectClosed()
  expect(events).toEqual(['SIGNED_OUT'])
})

it.each<[string, () => Promise<Response>]>([
  ['no hay red', async () => { throw new TypeError('Failed to fetch') }],
  ['el servidor responde 503', async () => json(503, { message: 'caído' })],
  ['el servidor responde 429', async () => json(429, { message: 'despacio' })],
])('si %s, la sesión no queda en el navegador', async (_, answer) => {
  await enter()
  fetchMock.mockImplementation(answer)
  await closeSession()
  await expectClosed()
  expect(events).toEqual(['SIGNED_OUT'])
})

it('con la sesión por vencer y sin red, también cierra', async () => {
  await enter(10)
  fetchMock.mockImplementation(async () => { throw new TypeError('Failed to fetch') })
  vi.useFakeTimers()
  const done = closeSession()
  await vi.advanceTimersByTimeAsync(60_000)
  await done.catch(() => {})
  expect(authCookies()).toEqual([])
})

it('si el servidor no contesta, a los 5 segundos la borra igual', async () => {
  await enter()
  fetchMock.mockImplementation(() => new Promise(() => {}))
  vi.useFakeTimers()
  const done = closeSession()
  await vi.advanceTimersByTimeAsync(4_900)
  expect(authCookies().length).toBeGreaterThan(1)
  await vi.advanceTimersByTimeAsync(200)
  await done
  expect(authCookies()).toEqual([])
})
