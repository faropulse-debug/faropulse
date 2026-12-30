import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Answer = { data: unknown; error: { message: string; status?: number } | null }
let answer: Answer
const refreshSession = vi.fn(async () => ({}))
const db = {
  rpc: async () => answer,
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
  // jsdom no implementa innerText.
  Object.defineProperty(HTMLElement.prototype, 'innerText', { configurable: true, get() { return this.textContent } })
  sessionStorage.setItem('faro_login_at', String(Date.now() - 1000))
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  sessionStorage.clear()
  delete (HTMLElement.prototype as { innerText?: string }).innerText
})

describe('S2-16 · el primer número exige datos', () => {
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

  it('con la sesión vencida registra el error y no el número', async () => {
    answer = { data: null, error: { message: 'JWT expired', status: 401 } }
    await dashboard()
    expect(refreshSession).toHaveBeenCalled()
    expect(sent().filter(e => e.event !== 'pestana')).toEqual([{ event: 'error_sesion', location_id: 'l1', detail: 'sesion' }])
  })
})

it('S2-16 · el ingreso que no puede leer los locales registra el error', async () => {
  answer = { data: null, error: { message: 'caída' } }
  await render(<LoginPage />)
  const type = (selector: string, value: string) => {
    const input = container.querySelector<HTMLInputElement>(selector)!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await act(async () => { type('input[type=email]', 'a@faropulse.test'); type('input[type=password]', 'x') })
  await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  await settle()
  expect(container.textContent).toContain('Error al cargar membresías')
  expect(sent()).toEqual([{ event: 'error_sesion', detail: 'locales' }])
})
