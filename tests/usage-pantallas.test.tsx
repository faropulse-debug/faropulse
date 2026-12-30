import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Answer = { data: unknown; error: { message: string; status?: number } | null }
let answer: Answer
let byRpc: Record<string, Answer>
const refreshSession = vi.fn(async () => ({}))
const db = {
  rpc: async (name: string) => byRpc[name] ?? answer,
  auth: { refreshSession, signInWithPassword: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
  from: () => ({ select: () => ({ eq: () => ({ eq: async () => answer }) }) }),
}
vi.mock('@/lib/supabase', () => ({ getSupabase: () => db }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: null, isLoading: false, error: null, locationId: 'l1', role: 'owner' }),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }),
}));
// Como El Pulso: dibuja importes en cero aunque no haya datos.
vi.mock('@/src/lib/widget-registry', () => ({
  getEnabledWidgets: () => [{
    id: 'w', title: 'W', category: 'diagnostic', gridSpan: { mobile: 12 }, component: () => <p>$ 0 · 0%</p>,
  }],
}));

import DashboardPage from '@/app/dashboard/owner/v2/page'
import LoginPage from '@/app/login/page'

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
const events = () => sent().map(e => e.event)

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  fetchMock.mockReset().mockImplementation(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchMock)
  byRpc = {}
  localStorage.clear()
  sessionStorage.setItem('faro_login_at', String(Date.now() - 1000))
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

describe('S2-16 · el primer número exige que lleguen las ventas', () => {
  const dashboard = async () => {
    await render(<DashboardPage />)
    expect(container.textContent).toContain('$ 0 · 0%')
  }

  it('con datos lo registra', async () => {
    answer = { data: [{ ventas: 1 }], error: null }
    await dashboard()
    expect(events().sort()).toEqual(['pestana', 'primer_numero'])
  })

  it('con el local vacío no lo registra', async () => {
    answer = { data: [], error: null }
    await dashboard()
    expect(events()).toEqual(['pestana'])
  })

  it('con P&L y sin ventas no lo registra', async () => {
    answer = { data: [], error: null }
    byRpc = { get_financial_results: { data: [{ monto: 1 }], error: null } }
    await dashboard()
    expect(events()).toEqual(['pestana'])
  })

  it('si falla la consulta de ventas no lo registra, aunque las demás respondan', async () => {
    answer = { data: [{ ventas: 1 }], error: null }
    byRpc = { get_ventas_mensuales: { data: null, error: { message: 'caída' } } }
    await dashboard()
    expect(events()).toEqual(['pestana'])
  })

  it('si el servidor ya no reconoce la sesión, el error sale en el próximo ingreso', async () => {
    localStorage.setItem('faro_usage_user', 'u1')
    fetchMock.mockImplementation(async () => new Response(null, { status: 401 }))
    answer = { data: null, error: { message: 'JWT expired', status: 401 } }
    await dashboard()
    await act(async () => root.unmount())
    container.remove()

    fetchMock.mockReset().mockImplementation(async () => new Response(null, { status: 204 }))
    answer = { data: [], error: null }
    await login()
    expect(sent()).toEqual([
      { event: 'ingreso' },
      { event: 'error_sesion', location_id: 'l1', detail: 'sesion', at: expect.any(Number) },
    ])
  })

  it('con la sesión vencida registra el error y no el número', async () => {
    answer = { data: null, error: { message: 'JWT expired', status: 401 } }
    await dashboard()
    expect(refreshSession).toHaveBeenCalled()
    expect(sent().filter(e => e.event !== 'pestana')).toEqual([{ event: 'error_sesion', location_id: 'l1', detail: 'sesion', at: expect.any(Number) }])
  })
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

it('S2-16 · el ingreso que no puede leer los locales registra el error', async () => {
  answer = { data: null, error: { message: 'caída' } }
  await login()
  expect(container.textContent).toContain('Error al cargar membresías')
  expect(sent()).toEqual([{ event: 'error_sesion', detail: 'locales', at: expect.any(Number) }])
})
