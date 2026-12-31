import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AuthProvider, syncActiveCookies, useAuth, type AuthContextValue } from '@/providers/AuthProvider'
import * as supabaseLib from '@/lib/supabase'

vi.mock('@/lib/navigate', () => ({ reloadAt: vi.fn() }));
import type { Membership } from '@/types/auth'

const LOC_A = 'aaaaaaaa-1111-1111-1111-111111111111'
const LOC_B = 'bbbbbbbb-2222-2222-2222-222222222222'
const STORAGE_KEY = 'faro_active_membership'

const membership = (id: string, role: Membership['role'], location_id?: string): Membership => ({
  id, role, location_id, user_id: 'u1', org_id: 'org-1', is_active: true,
  organization: { id: 'org-1', name: `Local ${id}`, slug: id, plan: 'pro' },
})
const MEMBERSHIPS = [membership('mA', 'owner', LOC_A), membership('mB', 'encargado', LOC_B)]

function cookie(name: string): string | null {
  return document.cookie.split('; ').find(c => c.startsWith(`${name}=`))?.split('=')[1] ?? null
}

// React solo acepta act() si el entorno lo declara.
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

type AuthCb = (event: string, session: unknown) => void

describe('cookie faro_location', () => {
  let root: Root
  let auth: AuthContextValue
  let emit: AuthCb

  function Probe() {
    const value = useAuth()
    React.useEffect(() => { auth = value })
    return null
  }

  // Monta el provider y resuelve la sesión, como una carga de página.
  async function load() {
    await act(async () => { root.render(<AuthProvider><Probe /></AuthProvider>) })
    await act(async () => {
      emit('INITIAL_SESSION', { user: { id: 'u1', email: 'u1@faropulse.test' } })
      await new Promise(r => setTimeout(r, 5))
    })
  }

  beforeEach(() => {
    localStorage.clear()
    for (const c of ['faro_role', 'faro_location']) document.cookie = `${c}=; path=/; max-age=0`
    window.history.replaceState(null, '', '/role-select')
    root = createRoot(document.createElement('div'))

    const query = (data: unknown) => {
      const q: Record<string, unknown> = {}
      q.select = () => q
      q.eq = () => q
      q.single = async () => ({ data, error: null })
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok)
      return q
    }
    vi.spyOn(supabaseLib, 'getSupabase').mockReturnValue({
      auth: {
        onAuthStateChange: (cb: AuthCb) => {
          emit = cb
          return { data: { subscription: { unsubscribe: () => {} } } }
        },
        signOut: async () => ({}),
      },
      from: (table: string) => query(table === 'profiles' ? { id: 'u1', full_name: 'U' } : MEMBERSHIPS),
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>)
  })

  afterEach(() => {
    act(() => root.unmount())
    vi.restoreAllMocks()
  })

  it('elegir un local guarda faro_location junto con faro_role', async () => {
    await load()
    act(() => auth.setActiveMembership('mB'))
    expect(cookie('faro_location')).toBe(LOC_B)
    expect(cookie('faro_role')).toBe('encargado')
  })

  it('salir borra las dos', async () => {
    await load()
    act(() => auth.setActiveMembership('mB'))
    await act(async () => { await auth.signOut() })
    expect(cookie('faro_location')).toBeNull()
    expect(cookie('faro_role')).toBeNull()
  })

  it('al recargar, la pantalla y la cookie quedan en el mismo local', async () => {
    await load()
    act(() => auth.setActiveMembership('mB'))
    act(() => root.unmount())
    root = createRoot(document.createElement('div'))
    await load()
    expect(auth.locationId).toBe(LOC_B)
    expect(cookie('faro_location')).toBe(LOC_B)
  })

  it('si difieren, manda el local recordado y la cookie se corrige', async () => {
    localStorage.setItem(STORAGE_KEY, 'mA')
    document.cookie = `faro_location=${LOC_B}; path=/`
    document.cookie = 'faro_role=encargado; path=/'
    await load()
    expect(auth.locationId).toBe(LOC_A)
    expect(cookie('faro_location')).toBe(LOC_A)
    expect(cookie('faro_role')).toBe('owner')
  })

  it('sin cookie no se inventa una: hay que elegir local', async () => {
    await load()
    expect(auth.locationId).toBe(LOC_A)
    expect(cookie('faro_location')).toBeNull()
  })

  it('pide recargar solo si corrigió la cookie dentro de /dashboard, y una sola vez', () => {
    document.cookie = `faro_location=${LOC_B}; path=/`
    expect(syncActiveCookies(MEMBERSHIPS[0])).toBe(false) // /role-select

    window.history.replaceState(null, '', '/dashboard/pnl')
    document.cookie = `faro_location=${LOC_B}; path=/`
    expect(syncActiveCookies(MEMBERSHIPS[0])).toBe(true)
    expect(syncActiveCookies(MEMBERSHIPS[0])).toBe(false)
  })

  it('un membership sin local no deja una cookie de otro', async () => {
    MEMBERSHIPS.push(membership('mC', 'staff'))
    try {
      await load()
      act(() => auth.setActiveMembership('mA'))
      act(() => auth.setActiveMembership('mC'))
      expect(cookie('faro_location')).toBeNull()
    } finally {
      MEMBERSHIPS.pop()
    }
  })
})
