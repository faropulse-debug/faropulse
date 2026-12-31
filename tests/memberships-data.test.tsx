import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AuthProvider, useAuth, type AuthContextValue } from '@/providers/AuthProvider'
import * as supabaseLib from '@/lib/supabase'

vi.mock('@/lib/navigate', () => ({ reloadAt: vi.fn() }));
import type { Membership } from '@/types/auth'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

type AuthCb = (event: string, session: unknown) => void

// Dos sucursales de la misma organización.
const membership = (id: string, name: string): Membership => ({
  id, role: 'owner', user_id: 'u1', org_id: 'org-1', location_id: `loc-${id}`, is_active: true,
  organization: { id: 'org-1', name: 'Grupo Demo', slug: 'demo', plan: 'pro' },
  location: { id: `loc-${id}`, name },
})
const CENTRO = membership('z', 'Centro')
const NORTE = membership('a', 'Norte')

describe('datos de los locales del usuario', () => {
  let root: Root
  let auth: AuthContextValue
  let emit: AuthCb
  let rows: Membership[]
  let selected: string[]

  function Probe() {
    const value = useAuth()
    React.useEffect(() => { auth = value })
    return null
  }

  // Una carga de página con la sesión de `userId`.
  async function load(userId = 'u1') {
    act(() => root.unmount())
    root = createRoot(document.createElement('div'))
    await act(async () => { root.render(<AuthProvider><Probe /></AuthProvider>) })
    await act(async () => {
      emit('INITIAL_SESSION', { user: { id: userId, email: `${userId}@faropulse.test` } })
      await new Promise(r => setTimeout(r, 5))
    })
  }

  beforeEach(() => {
    localStorage.clear()
    for (const c of ['faro_role', 'faro_location']) document.cookie = `${c}=; path=/; max-age=0`
    rows = [NORTE, CENTRO]
    selected = []
    root = createRoot(document.createElement('div'))
    vi.spyOn(supabaseLib, 'getSupabase').mockReturnValue({
      auth: {
        onAuthStateChange: (cb: AuthCb) => {
          emit = cb
          return { data: { subscription: { unsubscribe: () => {} } } }
        },
        signOut: async () => ({}),
      },
      from: (table: string) => {
        let userId = ''
        const q = {
          select: (columns: string) => { if (table === 'memberships') selected.push(columns); return q },
          eq: (column: string, value: string) => { if (column !== 'is_active') userId = value; return q },
          single: async () => ({ data: { id: userId, full_name: 'U' }, error: null }),
          then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [...rows], error: null }).then(ok),
        }
        return q
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>)
  })

  afterEach(() => {
    act(() => root.unmount())
    vi.restoreAllMocks()
  })

  it('el orden es el mismo aunque la base responda en otro', async () => {
    await load()
    const first = auth.user!.memberships.map(m => m.id)
    rows = [CENTRO, NORTE]
    await load()
    expect(first).toEqual(['z', 'a'])
    expect(auth.user!.memberships.map(m => m.id)).toEqual(first)
  })

  it('dos sucursales de la misma organización traen nombres distintos', async () => {
    await load()
    expect(selected[0]).toContain('location:locations(id, name)')
    expect(auth.user!.memberships.map(m => m.location?.name)).toEqual(['Centro', 'Norte'])
  })

  it('sin haber elegido nunca, no hay último local', async () => {
    await load()
    expect(auth.user!.lastMembership).toBeNull()
  })

  it('el último local sobrevive a cerrar sesión', async () => {
    await load()
    act(() => auth.setActiveMembership('a'))
    expect(auth.user!.lastMembership?.id).toBe('a')
    await act(async () => { await auth.signOut() })
    await load()
    expect(auth.user!.lastMembership?.id).toBe('a')
    expect(auth.user!.activeMembership?.id).toBe('z') // no decide el local activo
  })

  it('no vale si dejó de ser un local activo del usuario', async () => {
    await load()
    act(() => auth.setActiveMembership('a'))
    rows = [CENTRO]
    await load()
    expect(auth.user!.lastMembership).toBeNull()
  })

  it('no vale si el usuario pierde todos sus locales durante la sesión', async () => {
    await load()
    act(() => auth.setActiveMembership('a'))
    rows = []
    await act(async () => {
      emit('SIGNED_IN', { user: { id: 'u1', email: 'u1@faropulse.test' } })
      await new Promise(r => setTimeout(r, 5))
    })
    expect(auth.user!.lastMembership).toBeNull()
    expect(auth.user!.activeMembership?.id).toBe('a') // el local en pantalla se conserva, como antes
  })

  it('no vale para otro usuario del mismo navegador', async () => {
    await load('u1')
    act(() => auth.setActiveMembership('a'))
    await load('u2')
    expect(auth.user!.lastMembership).toBeNull()
  })
})
