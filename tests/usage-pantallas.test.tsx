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
vi.mock('@/src/lib/widget-registry', () => ({
  getEnabledWidgets: () => [{
    id: 'w', title: 'W', category: 'diagnostic', gridSpan: { mobile: 12 }, component: () => <p />,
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

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  fetchMock.mockReset().mockImplementation(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

it('S2-16 · con la sesión vencida registra el error', async () => {
  answer = { data: null, error: { message: 'JWT expired', status: 401 } }
  await render(<DashboardPage />)
  expect(refreshSession).toHaveBeenCalled()
  expect(sent()).toEqual([
    { event: 'pestana', location_id: 'l1', detail: 'operacion' },
    { event: 'error_sesion', location_id: 'l1', detail: 'sesion' },
  ])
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
