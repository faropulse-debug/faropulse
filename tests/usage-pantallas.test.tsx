import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Answer = { data: unknown; status?: number; error: { message: string; code?: string; status?: number } | null }
let answer: Answer
/** Respuestas distintas de `answer`, por consulta. */
let byRpc: Record<string, Answer | Promise<Answer>>
let pathname: string
let emit: (event: string, session: unknown) => void
const refreshSession = vi.fn(async (): Promise<{ error: { message: string } | null }> => ({ error: null }))
const db = {
  rpc: async (name: string) => byRpc[name] ?? answer,
  auth: {
    refreshSession,
    onAuthStateChange: (cb: typeof emit) => { emit = cb; return { data: { subscription: { unsubscribe: () => {} } } } },
    signInWithPassword: async () => ({ data: { user: { id: 'u1' } }, error: null }),
  },
  from: () => ({ select: () => ({ eq: () => ({ eq: async () => answer, single: async () => answer }) }) }),
}
vi.mock('@/lib/supabase', () => ({ getSupabase: () => db }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: null, isLoading: false, error: null, locationId: 'l1', role: 'owner' }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => pathname, useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/src/lib/widget-registry', () => ({
  getEnabledWidgets: () => [{
    id: 'w', title: 'W', category: 'diagnostic', gridSpan: { mobile: 12 }, component: () => <p />,
  }],
}));

import DashboardPage from '@/app/dashboard/owner/v2/page'
import LoginPage from '@/app/login/page'
import { AuthProvider } from '@/providers/AuthProvider'

let root: Root, container: HTMLElement
/** Dibuja y deja que terminen las consultas simuladas. */
async function render(ui: ReactElement) {
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  await act(async () => root.render(ui))
  await settle()
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 50)) })

const fetchMock = vi.fn()
const sent = () => fetchMock.mock.calls.filter(([url]) => url === '/api/usage').map(([, init]) => JSON.parse(init.body))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  fetchMock.mockReset().mockImplementation(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchMock)
  byRpc = {}
  pathname = '/dashboard/owner/v2'
  localStorage.clear()
  localStorage.setItem('faro_usage_user', 'u1')
  sessionStorage.setItem('faro_login_at', String(Date.now() - 1000))
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

it('S2-16 · abrir el tablero registra la pestaña', async () => {
  answer = { data: [], error: null }
  await render(<DashboardPage />)
  expect(sent()).toEqual([{ event: 'pestana', location_id: 'l1', detail: 'operacion' }])
})

it('S2-16 · el primer número sale cuando llegan las ventas, sin esperar al resto', async () => {
  answer = { data: [], error: null }
  byRpc = { get_ventas_mensuales: { data: [{ ventas: 1 }], error: null }, get_daily_sales_full: new Promise(() => {}) }
  await render(<DashboardPage />)
  expect(sent().map(e => e.event).sort()).toEqual(['pestana', 'primer_numero'])
})

it.each<[string, Answer, Answer]>([
  ['el local está vacío', { data: [], error: null }, { data: [], error: null }],
  ['hay otros datos y no ventas', { data: [{ monto: 1 }], error: null }, { data: [], error: null }],
  ['falla la consulta de ventas', { data: [{ ventas: 1 }], error: null }, { data: null, error: { message: 'caída' } }],
])('S2-16 · no hay primer número si %s', async (_, others, sales) => {
  answer = others
  byRpc = { get_ventas_mensuales: sales }
  await render(<DashboardPage />)
  expect(sent().map(e => e.event)).toEqual(['pestana'])
})

const ERROR = { event: 'error_sesion', user: 'u1', at: expect.any(Number) }

it('S2-16 · con la sesión vencida registra el error y no el número', async () => {
  answer = { data: null, error: { message: 'JWT expired', status: 401 } }
  await render(<DashboardPage />)
  expect(refreshSession).toHaveBeenCalled()
  expect(sent().filter(e => e.event !== 'pestana')).toEqual([{ ...ERROR, location_id: 'l1', detail: 'sesion' }])
})

const EXPIRED: Answer = { data: null, error: { message: 'JWT expired', status: 401 } }
const FAILED = { error: { message: 'refresh_token_not_found' } }
it.each<[string, typeof FAILED | { error: null }, Answer, boolean]>([
  ['no se renueva y el reintento vuelve vacío', FAILED, { data: [], error: null }, true],
  ['no se renueva y el reintento vuelve sin permiso', FAILED, { data: null, status: 401, error: { message: 'permission denied', code: '42501' } }, true],
  ['se renueva y el local está vacío', { error: null }, { data: [], error: null }, false],
  ['no se renueva y el reintento trae datos', FAILED, { data: [{ ventas: 1 }], error: null }, false],
])('S2-16 · sesión vencida: %s', async (_, refreshed, retried, isError) => {
  answer = EXPIRED
  refreshSession.mockImplementationOnce(async () => { answer = retried; return refreshed })
  await render(<DashboardPage />)
  expect(sent().filter(e => e.event === 'error_sesion')).toEqual(isError ? [{ ...ERROR, location_id: 'l1', detail: 'sesion' }] : [])
})

it('S2-16 · el reintento de una carga anterior no consume la medición del ingreso nuevo', async () => {
  sessionStorage.setItem('faro_login_at', String(Date.now() - 5000))
  answer = EXPIRED
  const newLogin = String(Date.now())
  refreshSession.mockImplementationOnce(async () => {
    sessionStorage.setItem('faro_login_at', newLogin)
    answer = { data: [{ ventas: 1 }], error: null }
    return { error: null }
  })
  await render(<DashboardPage />)
  expect(refreshSession).toHaveBeenCalled()
  expect(sent().filter(e => e.event === 'primer_numero')).toEqual([])
  expect(sessionStorage.getItem('faro_login_at')).toBe(newLogin)
})

async function login() {
  await render(<LoginPage />)
  const type = (selector: string, value: string) => {
    const input = container.querySelector<HTMLInputElement>(selector)!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await act(async () => { type('input[type=email]', 'a@faropulse.test'); type('input[type=password]', 'x') })
  await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  await settle()
}

it('S2-16 · iniciar sesión registra el ingreso', async () => {
  answer = { data: [], error: null }
  await login()
  expect(sent()).toEqual([{ event: 'ingreso' }])
})

it('S2-16 · si no se pueden leer los locales, registra el ingreso y el error', async () => {
  localStorage.clear() // primera vez en este navegador
  answer = { data: null, error: { message: 'caída' } }
  await login()
  expect(container.textContent).toContain('Error al cargar membresías')
  expect(sent()).toEqual([{ event: 'ingreso' }, { ...ERROR, detail: 'locales' }])
})

it('S2-16 · un error de carga durante el ingreso se registra al verlo, una sola vez', async () => {
  answer = { data: null, error: { message: 'caída' } }
  pathname = '/login'
  await render(<AuthProvider><p /></AuthProvider>)
  await act(async () => emit('SIGNED_IN', { user: { id: 'u1' } }))
  await settle()
  expect(sent()).toEqual([])
  pathname = '/role-select'
  await act(async () => root.render(<AuthProvider><p /></AuthProvider>))
  expect(sent()).toEqual([{ ...ERROR, detail: 'locales' }])
  pathname = '/dashboard/owner/v2'
  await act(async () => root.render(<AuthProvider><p /></AuthProvider>))
  expect(sent()).toHaveLength(1)
})
