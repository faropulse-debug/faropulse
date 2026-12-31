import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const push = vi.fn(), signOut = vi.fn(async () => {})
let user: unknown
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user, signOut }) }));

import { DashboardHeader } from '@/components/dashboard/DashboardHeader'

const local = (name: string | null) => ({ id: name, organization: { name: 'Grupo QA' }, location: name && { id: name, name } })
let root: Root, container: HTMLElement
async function render(names: (string | null)[]) {
  const memberships = names.map(local)
  user = { memberships, activeMembership: memberships[0] }
  await act(async () => root.render(<DashboardHeader />))
}
const button = () => [...container.querySelectorAll('button')].find(b => b.textContent === 'Cerrar sesión')!

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals() })

it('SF-5a · muestra el local que se está mirando y lleva a elegir otro', async () => {
  await render(['Norte', 'Centro'])
  expect(container.querySelector('h1')!.textContent).toBe('Norte')
  expect(container.textContent).toContain('Grupo QA')
  const link = container.querySelector('a')!
  expect([link.textContent, link.getAttribute('href')]).toEqual(['Cambiar local', '/role-select'])
})

it('SF-5a · con un solo local no ofrece cambiarlo', async () => {
  await render(['Norte'])
  expect(container.querySelector('a')).toBeNull()
  expect(button()).toBeDefined()
})

it('SF-5a · sin nombre de local muestra el de la organización, una sola vez', async () => {
  await render([null])
  expect(container.textContent!.match(/Grupo QA/g)).toHaveLength(1)
})

it.each([['bien', async () => {}], ['mal', async () => { throw new Error('red') }]])(
  'SF-5a · cerrar sesión termina en el ingreso aunque salga %s', async (_, result) => {
    signOut.mockImplementationOnce(result)
    await render(['Norte'])
    await act(async () => { button().click() })
    expect(signOut).toHaveBeenCalledOnce()
    expect(push).toHaveBeenCalledExactlyOnceWith('/login')
  })
