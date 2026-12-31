import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import RoleSelectPage from '@/app/role-select/page'
import { AuthProvider } from '@/providers/AuthProvider'
import * as supabaseLib from '@/lib/supabase'

// Los ; de los vi.mock van: sin ellos vitest 4.1.12 no puede cargar el archivo.
const push = vi.fn()
const reloadAt = vi.hoisted(() => vi.fn())
vi.mock('@/lib/navigate', () => ({ reloadAt }));
vi.mock('next/navigation', () => ({ usePathname: () => '/role-select', useRouter: () => ({ push }) }));
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

// React solo acepta act() si el entorno lo declara.
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const NO_ACCESS = 'No tenés acceso a ningún local'
const SESSION = { user: { id: 'u1', email: 'u1@faropulse.test' }, access_token: 'jwt' }
const PROFILE = { data: { id: 'u1', full_name: 'Ana Prueba' }, error: null }
const LOCALES = {
  data: [{
    id: 'm1', user_id: 'u1', org_id: 'o1', location_id: 'l1', role: 'owner', is_active: true,
    organization: { id: 'o1', name: 'Grupo Demo', slug: 'uno', plan: 'pro' },
    location: { id: 'l1', name: 'Local Uno' },
  }],
  error: null,
}
const NONE = { data: [], error: null }
const FAILED = { data: null, error: { message: 'timeout' } }
const never = () => new Promise<never>(() => {})

type Answer = () => Promise<unknown>
const answer = (value: unknown): Answer => async () => value

describe('/role-select: estados de sesión', () => {
  let container: HTMLDivElement
  let root: Root
  let emit: (event: string, session: unknown) => void
  let profiles: Answer
  let memberships: Answer
  let getSession: ReturnType<typeof vi.fn>
  let signOut: ReturnType<typeof vi.fn>
  let sawNoAccess: boolean
  let observer: MutationObserver

  const text = () => container.textContent ?? ''
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === label)
  const flush = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  async function send(event: string, session: unknown) {
    act(() => emit(event, session))
    await flush()
  }
  async function click(label: string) {
    const el = button(label)
    if (!el) throw new Error(`No está el botón "${label}"`)
    act(() => el.click())
    await flush()
  }

  beforeEach(async () => {
    vi.useFakeTimers()
    localStorage.clear()
    push.mockClear()
    reloadAt.mockClear()
    profiles = answer(PROFILE)
    memberships = answer(LOCALES)
    getSession = vi.fn(async () => ({ data: { session: SESSION } }))
    signOut = vi.fn(async () => ({ error: null }))

    vi.spyOn(supabaseLib, 'getSupabase').mockReturnValue({
      auth: {
        onAuthStateChange: (cb: typeof emit) => {
          emit = cb
          return { data: { subscription: { unsubscribe: () => {} } } }
        },
        getSession, signOut,
      },
      from: (table: string) => {
        const q: Record<string, unknown> = {}
        q.select = q.eq = q.order = () => q
        q.single = () => profiles()
        q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
          (table === 'memberships' ? memberships() : never()).then(ok, ko)
        return q
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>)

    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    sawNoAccess = false
    observer = new MutationObserver(() => { if (text().includes(NO_ACCESS)) sawNoAccess = true })
    observer.observe(container, { childList: true, characterData: true, subtree: true })
    await act(async () => { root.render(<AuthProvider><RoleSelectPage /></AuthProvider>) })
  })

  afterEach(() => {
    observer.disconnect()
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function expectError(message: string) {
    expect(text()).toContain(message)
    expect(button('Reintentar')).toBeDefined()
    expect(button('Salir')).toBeDefined()
    expect(sawNoAccess).toBe(false)
  }

  it('control positivo: consulta correcta con 0 memberships → sin acceso', async () => {
    memberships = answer(NONE)
    await send('INITIAL_SESSION', SESSION)
    expect(text()).toContain(NO_ACCESS)
    expect(button('Cerrar sesión')).toBeDefined()
  })

  it.each([
    ['memberships devuelve error', () => { memberships = answer(FAILED) }],
    ['profiles devuelve error', () => { profiles = answer(FAILED) }],
    ['memberships lanza una excepción', () => { memberships = async () => { throw new Error('red') } }],
    ['error de profiles con 0 memberships', () => { profiles = answer(FAILED); memberships = answer(NONE) }],
  ])('%s → error con Reintentar y Salir, nunca sin acceso', async (_name, arrange) => {
    arrange()
    await send('INITIAL_SESSION', SESSION)
    expectError('No pudimos cargar tus locales')
  })

  it('Reintentar vuelve a consultar y muestra el local', async () => {
    memberships = answer(FAILED)
    await send('INITIAL_SESSION', SESSION)
    memberships = answer(LOCALES)
    await click('Reintentar')
    expect(text()).toContain('Local Uno')
    expect(button('Reintentar')).toBeUndefined()
    expect(sawNoAccess).toBe(false)
  })

  it('Reintentar sin sesión vuelve al error, no queda cargando', async () => {
    memberships = answer(FAILED)
    await send('INITIAL_SESSION', SESSION)
    getSession.mockResolvedValue({ data: { session: null } })
    await click('Reintentar')
    expectError('No pudimos confirmar tu sesión')
  })

  it('Reintentar que no responde vuelve al error a los 8 s', async () => {
    memberships = answer(FAILED)
    await send('INITIAL_SESSION', SESSION)
    getSession.mockImplementation(never)
    await click('Reintentar')
    expect(text()).toContain('Cargando locales...')
    await flush(8_000)
    expectError('No pudimos cargar tus locales')
  })

  it('Salir cierra la sesión y va al login, aunque el cierre falle', async () => {
    memberships = answer(FAILED)
    await send('INITIAL_SESSION', SESSION)
    signOut.mockResolvedValue({ error: { message: 'red' } })
    await click('Salir')
    expect(signOut).toHaveBeenCalledOnce()
    expect(reloadAt).toHaveBeenCalledExactlyOnceWith('/login')
    expect(sawNoAccess).toBe(false)
  })

  it('sesión vacía al inicio: resolviendo, y error si a los 8 s no llegó', async () => {
    await send('INITIAL_SESSION', null)
    expect(text()).toContain('Confirmando tu sesión...')
    await flush(7_999)
    expect(text()).toContain('Confirmando tu sesión...')
    await flush(1)
    expectError('No pudimos confirmar tu sesión')
  })

  it('si no llega ningún evento, error a los 8 s', async () => {
    await flush(8_000)
    expectError('No pudimos confirmar tu sesión')
  })

  it('consulta colgada: error a los 8 s, y si responde tarde se recupera', async () => {
    let respond!: (value: unknown) => void
    memberships = () => new Promise(resolve => { respond = resolve })
    await send('INITIAL_SESSION', SESSION)
    await flush(8_000)
    expectError('No pudimos cargar tus locales')
    respond(LOCALES)
    await flush()
    expect(text()).toContain('Local Uno')
  })

  it('Reintentar descarta la respuesta de la consulta anterior', async () => {
    let respondOld!: (value: unknown) => void
    let respondSession!: (value: unknown) => void
    memberships = () => new Promise(resolve => { respondOld = resolve })
    await send('INITIAL_SESSION', SESSION)
    await flush(8_000)
    getSession.mockImplementation(() => new Promise(resolve => { respondSession = resolve }))
    await click('Reintentar')
    respondOld(NONE)
    await flush()
    expect(text()).toContain('Cargando locales...')
    memberships = answer(LOCALES)
    respondSession({ data: { session: SESSION } })
    await flush()
    expect(text()).toContain('Local Uno')
    expect(sawNoAccess).toBe(false)
  })

  it('una respuesta vieja con 0 locales no reemplaza el error de una más nueva', async () => {
    let respondOld!: (value: unknown) => void
    memberships = () => new Promise(resolve => { respondOld = resolve })
    await send('INITIAL_SESSION', SESSION)
    memberships = answer(FAILED)
    await send('SIGNED_IN', SESSION)
    respondOld(NONE)
    await flush()
    expectError('No pudimos cargar tus locales')
  })

  it('SIGNED_IN repetidos no estiran el plazo de 8 s', async () => {
    memberships = never
    await send('INITIAL_SESSION', SESSION)
    await flush(6_000)
    await send('SIGNED_IN', SESSION)
    await flush(1_999)
    expect(text()).toContain('Cargando locales...')
    await flush(1)
    expectError('No pudimos cargar tus locales')
  })

  it('si la sesión se cierra durante Reintentar, queda cerrada', async () => {
    let respondSession!: (value: unknown) => void
    memberships = answer(FAILED)
    await send('INITIAL_SESSION', SESSION)
    getSession.mockImplementation(() => new Promise(resolve => { respondSession = resolve }))
    await click('Reintentar')
    await send('SIGNED_OUT', null)
    respondSession({ data: { session: null } })
    await flush()
    expect(text()).toContain('Tu sesión se cerró.')
  })

  it('con locales en pantalla, un refresco que falla no los saca', async () => {
    await send('INITIAL_SESSION', SESSION)
    memberships = answer(FAILED)
    await send('SIGNED_IN', SESSION)
    await flush(8_000)
    expect(text()).toContain('Local Uno')
    expect(button('Reintentar')).toBeUndefined()
  })

  it('una respuesta que llega después de salir no vuelve a cargar al usuario', async () => {
    let respond!: (value: unknown) => void
    memberships = () => new Promise(resolve => { respond = resolve })
    await send('INITIAL_SESSION', SESSION)
    await send('SIGNED_OUT', null)
    respond(LOCALES)
    await flush()
    expect(text()).toContain('Tu sesión se cerró.')
    expect(text()).not.toContain('Local Uno')
    expect(sawNoAccess).toBe(false)
  })

  it('el error de una consulta vieja no tapa el resultado de una más nueva', async () => {
    let fail!: (value: unknown) => void
    memberships = () => new Promise(resolve => { fail = resolve })
    await send('INITIAL_SESSION', SESSION)
    memberships = answer(LOCALES)
    await send('SIGNED_IN', SESSION)
    fail(FAILED)
    await flush()
    expect(text()).toContain('Local Uno')
  })
})
