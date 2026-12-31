import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { AuthProvider } from '@/providers/AuthProvider'
import RoleSelectPage from '@/app/role-select/page'
import * as supabaseLib from '@/lib/supabase'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'

// Mock next/navigation
vi.mock('next/navigation', () => ({
  usePathname: () => '/role-select', useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}))

// DOM query helpers
function queryByText(container: HTMLElement, text: string | RegExp): HTMLElement | null {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    const el = node as HTMLElement
    const content = el.textContent || ''
    if (typeof text === 'string' ? content.includes(text) : text.test(content)) {
      return el
    }
  }
  return null
}

async function findByText(
  container: HTMLElement,
  text: string | RegExp,
  timeoutMs = 1000,
): Promise<HTMLElement> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const el = queryByText(container, text)
    if (el) return el
    await new Promise(r => setTimeout(r, 10))
  }
  throw new Error(`Element with text "${text}" not found within ${timeoutMs}ms`)
}

function createQueryBuilder(resolveData: unknown, delayMs = 0) {
  const builder: Record<string, unknown> = {
    select: vi.fn().mockImplementation(() => builder),
    eq: vi.fn().mockImplementation(() => builder),
    single: vi.fn().mockImplementation(async () => {
      if (delayMs > 0) await new Promise(r => setTimeout(r, delayMs))
      return resolveData
    }),
    then: (onfulfilled: (value: unknown) => unknown, onrejected: (reason: unknown) => unknown) => {
      const p = delayMs > 0
        ? new Promise(r => setTimeout(r, delayMs)).then(() => resolveData)
        : Promise.resolve(resolveData)
      return p.then(onfulfilled, onrejected)
    },
  }
  return builder
}

describe('S2-0: race de INITIAL_SESSION en /role-select', () => {
  let container: HTMLDivElement
  let root: Root
  let authCallback: ((event: AuthChangeEvent, session: Session | null) => void) | null = null

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    authCallback = null
    localStorage.clear()
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
  })

  function setupSupabaseMock(options: {
    profile?: unknown
    memberships?: unknown[]
    membershipsDelay?: number
  }) {
    const mockClient = {
      auth: {
        onAuthStateChange: vi.fn((cb) => {
          authCallback = cb
          return { data: { subscription: { unsubscribe: vi.fn() } } }
        }),
        signOut: vi.fn().mockResolvedValue({}),
      },
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return createQueryBuilder({
            data: options.profile ?? { id: 'u1', full_name: 'Owner User' },
            error: null,
          })
        }
        if (table === 'memberships') {
          return createQueryBuilder(
            {
              data: options.memberships ?? [
                {
                  id: 'm1',
                  user_id: 'u1',
                  role: 'owner',
                  is_active: true,
                  location_id: 'loc-1',
                  organization: { id: 'org-1', name: 'Grupo Demo', slug: 'demo', plan: 'pro' },
                  location: { id: 'loc-1', name: 'Pizzería Demo' },
                },
              ],
              error: null,
            },
            options.membershipsDelay ?? 0,
          )
        }
        return createQueryBuilder({ data: [], error: null })
      }),
    }

    vi.spyOn(supabaseLib, 'getSupabase').mockReturnValue(mockClient)
  }

  it(
    'si INITIAL_SESSION llega con session=null antes de SIGNED_IN, nunca debe mostrar "No tenés acceso a ningún local" para un usuario legítimo',
    async () => {
      setupSupabaseMock({
        memberships: [
          {
            id: 'm1',
            user_id: 'u1',
            role: 'owner',
            is_active: true,
            location_id: 'loc-1',
            organization: { id: 'org-1', name: 'Grupo Demo', slug: 'demo', plan: 'pro' },
            location: { id: 'loc-1', name: 'Pizzería Demo' },
          },
        ],
        membershipsDelay: 20,
      })

      // 1. Montar componente
      await act(async () => {
        root.render(
          <AuthProvider>
            <RoleSelectPage />
          </AuthProvider>,
        )
      })

      expect(authCallback).not.toBeNull()

      // En el montaje inicial, isLoading=true muestra "Cargando locales..."
      expect(queryByText(container, 'Cargando locales...')).not.toBeNull()
      expect(queryByText(container, 'No tenés acceso a ningún local')).toBeNull()

      // Historial de si en algún momento se vio el mensaje indebido
      let sawFalseNoAccess = false

      // 2. Simular race: Supabase emite INITIAL_SESSION con session: null
      await act(async () => {
        authCallback!('INITIAL_SESSION', null)
      })

      // Verificamos el estado inmediatamente tras INITIAL_SESSION null
      if (queryByText(container, 'No tenés acceso a ningún local')) {
        sawFalseNoAccess = true
      }

      // 3. Unos ms después, el cliente resuelve la sesión y emite SIGNED_IN
      const mockSession = {
        user: { id: 'u1', email: 'owner@faropulse.test' },
        access_token: 'valid-jwt',
      } as unknown as Session

      await act(async () => {
        authCallback!('SIGNED_IN', mockSession)
      })

      // Durante la resolución de buildUser (microtask + queries), verificamos si sigue en falso "sin acceso"
      if (queryByText(container, 'No tenés acceso a ningún local')) {
        sawFalseNoAccess = true
      }

      // 4. Esperar a que buildUser complete y muestre el local
      const locationCard = await findByText(container, 'Pizzería Demo')
      expect(locationCard).not.toBeNull()

      // ASSERTION CRÍTICA: El texto "No tenés acceso a ningún local" NUNCA debió
      // renderizarse en ningún momento de la secuencia para un usuario que sí tiene 1 membership.
      expect(sawFalseNoAccess).toBe(false)
    },
  )

  it('control positivo: un usuario autenticado con 0 memberships SÍ debe ver "No tenés acceso a ningún local"', async () => {
    setupSupabaseMock({
      memberships: [], // 0 memberships legítimo
      membershipsDelay: 10,
    })

    // Montar componente
    await act(async () => {
      root.render(
        <AuthProvider>
          <RoleSelectPage />
        </AuthProvider>,
      )
    })

    // Usuario inicia sesión con 0 memberships
    const mockSession = {
      user: { id: 'u1', email: 'no-membership@faropulse.test' },
      access_token: 'valid-jwt',
    } as unknown as Session

    await act(async () => {
      authCallback!('INITIAL_SESSION', null)
      authCallback!('SIGNED_IN', mockSession)
    })

    // Esperar a que resuelva buildUser
    const noAccessEl = await findByText(container, 'No tenés acceso a ningún local. Contactá al administrador.')
    expect(noAccessEl).not.toBeNull()
  })

  async function sawNoAccessDuringSession(
    event: 'TOKEN_REFRESHED' | 'SIGNED_IN',
    membershipsDelay: number,
  ) {
    setupSupabaseMock({ membershipsDelay })

    // Registramos cada actualización del DOM hasta que aparezca el local.
    let sawNoAccess = false
    const observer = new MutationObserver(() => {
      if (queryByText(container, 'No tenés acceso a ningún local')) {
        sawNoAccess = true
      }
    })
    observer.observe(container, { childList: true, characterData: true, subtree: true })

    try {
      await act(async () => {
        root.render(
          <AuthProvider>
            <RoleSelectPage />
          </AuthProvider>,
        )
      })

      await act(async () => {
        authCallback!('INITIAL_SESSION', null)
      })

      const mockSession = {
        user: { id: 'u1', email: 'owner@faropulse.test' },
        access_token: event === 'TOKEN_REFRESHED' ? 'refreshed-jwt' : 'valid-jwt',
      } as unknown as Session

      await act(async () => {
        authCallback!(event, mockSession)
      })

      await findByText(container, 'Pizzería Demo')
      return sawNoAccess
    } finally {
      observer.disconnect()
    }
  }

  it('B1: nunca muestra "No tenés acceso a ningún local" con INITIAL_SESSION null seguido de TOKEN_REFRESHED', async () => {
    const sawNoAccess = await sawNoAccessDuringSession('TOKEN_REFRESHED', 10)
    expect(sawNoAccess).toBe(false)
  })

  it('B2: nunca muestra "No tenés acceso a ningún local" con INITIAL_SESSION null seguido de SIGNED_IN y carga lenta de memberships', async () => {
    const sawNoAccess = await sawNoAccessDuringSession('SIGNED_IN', 50)
    expect(sawNoAccess).toBe(false)
  })

  it.each([['cerrada', 's1', false], ['abierta', 's2', true]])(
    'otra pestaña avisa que renovó una sesión %s', async (_, id, enters) => {
      document.cookie = 'faro_sesion_cerrada=s1; path=/'
      setupSupabaseMock({})
      await act(async () => root.render(<AuthProvider><RoleSelectPage /></AuthProvider>))
      const token = `x.${btoa(JSON.stringify({ session_id: id }))}.x`
      await act(async () => {
        authCallback?.('TOKEN_REFRESHED', { access_token: token, user: { id: 'u1', email: 'a@faropulse.test' } } as Session)
        await new Promise(r => setTimeout(r, 50))
      })
      expect(supabaseLib.getSupabase().from).toHaveBeenCalledTimes(enters ? 2 : 0)
      document.cookie = 'faro_sesion_cerrada=; path=/; max-age=0'
    })
})
