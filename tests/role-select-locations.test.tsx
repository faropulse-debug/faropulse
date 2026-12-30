import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import RoleSelectPage from '@/app/role-select/page'
import type { AuthUser, Membership } from '@/types/auth'

const push = vi.fn()
const setActiveMembership = vi.fn()
let user: AuthUser
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user, status: 'ready', isLoading: false, setActiveMembership }),
}))

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const centro: Membership = {
  id: 'm1', user_id: 'u1', org_id: 'o1', role: 'owner', is_active: true,
  organization: { id: 'o1', name: 'Grupo Demo', slug: 'demo', plan: 'pro' },
  location_id: 'l1', location: { id: 'l1', name: 'Centro' },
}
const norte: Membership = {
  ...centro, id: 'm2', role: 'encargado',
  location_id: 'l2', location: { id: 'l2', name: 'Norte' },
}

describe('S2-3 · selección de local', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.clearAllMocks()
    container = document.createElement('div')
    root = createRoot(container)
  })

  afterEach(() => act(() => root.unmount()))

  function render(memberships: Membership[], lastMembership: Membership | null = null) {
    user = {
      profile: { id: 'u1', full_name: null, email: 'prueba@example.test' },
      memberships, activeMembership: memberships[0], lastMembership,
    }
    act(() => root.render(<RoleSelectPage />))
  }

  function button(text: string) {
    const match = [...container.querySelectorAll('button')].find(b => b.textContent?.includes(text))
    if (!match) throw new Error(`Falta el botón ${text}`)
    return match
  }

  it.each(['manager', 'staff'] as const)('con un único local, %s entra directo sin pistas de otros locales', role => {
    render([{ ...centro, role }], norte)
    expect(container.querySelector('h2')?.textContent).toBe('¿Qué querés hacer en Centro?')
    expect(container.textContent).not.toMatch(/Volver|Norte|Grupo Demo|Último usado|locales|\d|prueba/i)
    expect(button('Datos Operativos').disabled).toBe(false)
    expect(button('Carga de Información').disabled).toBe(true)
    act(() => button('Datos Operativos').click())
    expect(setActiveMembership).toHaveBeenCalledWith(centro.id)
    expect(setActiveMembership).toHaveBeenCalledBefore(push)
    expect(push).toHaveBeenCalledWith('/dashboard/owner/v2?modulo=operaciones')
  })

  it('destaca solo el último usado, muestra cada rol y permite elegir y volver', () => {
    render([centro, norte], norte)
    expect(container.textContent).not.toMatch(/Grupo Demo|Datos Operativos/)
    expect(button('Centro').textContent).toContain('Dueño')
    expect(button('Centro').textContent).not.toContain('Último usado')
    expect(button('Norte').textContent).toContain('Encargado')
    expect(button('Norte').textContent).toContain('Último usado')
    expect(setActiveMembership).not.toHaveBeenCalled()

    act(() => button('Norte').click())
    expect(setActiveMembership).toHaveBeenCalledWith(norte.id)
    expect(container.querySelector('h2')?.textContent).toBe('¿Qué querés hacer en Norte?')
    expect(button('Datos de Negocio').disabled).toBe(true)
    act(() => button('Volver').click())
    act(() => button('Centro').click())
    expect(setActiveMembership).toHaveBeenLastCalledWith(centro.id)
    expect(button('Datos de Negocio').disabled).toBe(false)
  })

  it.each([
    ['owner', 'Dueño'], ['manager', 'Gerente'], ['encargado', 'Encargado'], ['staff', 'Equipo'],
  ] as const)('muestra %s como %s', (role, label) => {
    render([{ ...centro, role }, norte])
    expect(button('Centro').textContent).toBe(`Centro${label}`)
  })

  it('sin historial muestra todos los locales sin destacar el activo ni sustituir nombres ausentes', () => {
    render([centro, norte, { ...centro, id: 'm3', location_id: 'l3', location: null }])
    expect(container.textContent).not.toMatch(/Último usado|Grupo Demo/)
    expect(button('Centro')).toBeDefined()
    expect(button('Norte')).toBeDefined()
    act(() => button('No configurado').click())
    expect(container.querySelector('h2')?.textContent).toContain('No configurado')
  })
})
