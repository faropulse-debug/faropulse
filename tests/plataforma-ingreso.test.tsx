import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { mfa, rpc, getUser, admins, onAuthStateChange, getSession, reloadAt } = vi.hoisted(() => ({
  onAuthStateChange: vi.fn(), getSession: vi.fn(), reloadAt: vi.fn(),
  mfa: { getAuthenticatorAssuranceLevel: vi.fn(), listFactors: vi.fn(), enroll: vi.fn(), unenroll: vi.fn(), challengeAndVerify: vi.fn() },
  rpc: vi.fn(), getUser: vi.fn(), admins: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ auth: { mfa, onAuthStateChange, getSession }, rpc }) }))
vi.mock('@/lib/navigate', () => ({ reloadAt }))
vi.mock('@/lib/session', async original => ({ ...await original<typeof import('@/lib/session')>(), closeSession: vi.fn() }))
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser } }) }))
vi.mock('@supabase/supabase-js', () => {
  const chain: Record<string, unknown> = {}
  chain.select = chain.eq = () => chain
  chain.maybeSingle = admins
  return { createClient: () => ({ from: () => chain }) }
})

import PlataformaPage from '@/app/plataforma/page'
import { GET } from '@/app/api/plataforma/acceso/route'
import { isPlatformLogin } from '@/lib/redirectAfterLogin'
import { proxy } from '@/proxy'

const level = (currentLevel: string) => mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({ data: { currentLevel }, error: null })
const factors = (totp: { id: string }[], all = totp) => mfa.listFactors.mockResolvedValue({ data: { totp, all }, error: null })
const row = (over = {}) => ({
  org_id: 'o1', cliente: 'Cliente Uno', location_id: 'l1', local: 'Centro', usuarios_activos: 3, ultimo_uso: null,
  ultima_carga: '2026-12-30T12:00:00Z', configurado: true, sin_acceso_7d: 1, errores_sesion_7d: 2, ...over,
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root, box: HTMLElement
const text = () => box.textContent ?? ''
async function render(page: ReactElement) {
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
  await act(async () => { root.render(page) })
}
async function type(code: string) {
  const input = box.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, code)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const click = (label: string) => act(async () => {
  [...box.querySelectorAll('button')].find(b => b.textContent === label)!.click()
})

beforeEach(() => {
  vi.resetAllMocks()
  onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })
  rpc.mockResolvedValue({ data: [row()], error: null })
  mfa.enroll.mockResolvedValue({ data: { id: 'f-nuevo', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg/>', secret: 'CLAVE' } }, error: null })
  mfa.unenroll.mockResolvedValue({ error: null })
})
afterEach(async () => {
  if (root) await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('SF-6 · pantalla del administrador', () => {
  it('la primera vez pide activar, y descarta un intento sin terminar', async () => {
    level('aal1'); factors([], [{ id: 'f-viejo' }])
    await render(<PlataformaPage />)
    expect(text()).toContain('Activá la doble verificación')
    expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'f-viejo' })
    expect(text()).toContain('CLAVE')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('con la aplicación ya activada pide el código y no crea otra clave', async () => {
    level('aal1'); factors([{ id: 'f1' }])
    mfa.challengeAndVerify.mockResolvedValueOnce({ error: { code: 'mfa_verification_failed' } }).mockResolvedValueOnce({ error: null })
    await render(<PlataformaPage />)
    expect(text()).toContain('Ingresá tu código')
    expect(mfa.enroll).not.toHaveBeenCalled()

    await type('111111'); await click('Ingresar')
    expect(box.querySelector('[role=alert]')?.textContent).toContain('no es correcto')
    expect(rpc).not.toHaveBeenCalled()

    await type('222222'); await click('Ingresar')
    expect(text()).toContain('Cliente Uno')
    expect(mfa.challengeAndVerify).toHaveBeenLastCalledWith({ factorId: 'f1', code: '222222' })
  })

  it('con la doble verificación hecha muestra los clientes', async () => {
    level('aal2')
    rpc.mockResolvedValue({ data: [row(), row({ location_id: 'l2', local: 'Norte' }), row({ org_id: 'o2', cliente: 'Cliente Dos', location_id: null, local: null })], error: null })
    await render(<PlataformaPage />)
    expect([...box.querySelectorAll('h3')].map(h => h.textContent)).toEqual(['Cliente Uno', 'Cliente Dos'])
    expect(text()).toContain('Norte')
    expect(text()).toContain('Sin locales.')
  })

  it('si algo falla lo dice, y se puede reintentar', async () => {
    mfa.getAuthenticatorAssuranceLevel.mockResolvedValueOnce({ data: null, error: new Error('red') })
    await render(<PlataformaPage />)
    expect(text()).toContain('No se pudo cargar. Revisá')
    level('aal2'); rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    await click('Reintentar')
    expect(text()).toContain('No se pudo cargar el estado de los clientes.')
    await click('Reintentar')
    expect(text()).toContain('Cliente Uno')
  })
})

describe('SF-6 · la sesión cambia con la pantalla abierta', () => {
  const session = (id: string, aal: string) => ({ user: { id }, access_token: `x.${btoa(JSON.stringify({ aal }))}.x` })
  const emit = (event: string, s: unknown) => act(async () => { onAuthStateChange.mock.calls[0][0](event, s) })
  async function inside() {
    level('aal2')
    await render(<PlataformaPage />)
    await emit('SIGNED_IN', session('admin', 'aal2'))
    expect(text()).toContain('Cliente Uno')
  }

  it('si se cierra en otra pestaña, saca los datos y sale', async () => {
    await inside()
    await emit('SIGNED_OUT', null)
    expect(text()).not.toContain('Cliente Uno')
    expect(reloadAt).toHaveBeenCalledExactlyOnceWith('/plataforma')
  })

  it('si entra otra cuenta, saca los datos y sale', async () => {
    await inside()
    await emit('SIGNED_IN', session('otra', 'aal1'))
    expect(text()).not.toContain('Cliente Uno')
    expect(reloadAt).toHaveBeenCalledOnce()
  })

  it('si la misma cuenta pierde la doble verificación, vuelve a pedir el código', async () => {
    await inside()
    level('aal1'); factors([{ id: 'f1' }])
    await emit('SIGNED_IN', session('admin', 'aal1'))
    expect(text()).not.toContain('Cliente Uno')
    expect(text()).toContain('Ingresá tu código')
    expect(reloadAt).not.toHaveBeenCalled()
  })

  it('un cierre que el servidor no confirmó saca los datos aunque la ventana siga a la vista', async () => {
    await inside()
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'otra-cosa' })) })
    expect(text()).toContain('Cliente Uno')
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'faro-sesion-cerrada' })) })
    expect(text()).not.toContain('Cliente Uno')
    expect(reloadAt).toHaveBeenCalledExactlyOnceWith('/plataforma')
  })

  it('un cierre sin ningún aviso se nota al recuperar el foco', async () => {
    await inside()
    getSession.mockResolvedValue({ data: { session: null }, error: null })
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(text()).not.toContain('Cliente Uno')
  })

  it.each([
    ['código correcto', { error: null }],
    ['activación vencida', { error: { code: 'mfa_factor_not_found' } }],
    ['código equivocado', { error: { code: 'mfa_verification_failed' } }],
  ])('una comprobación que contesta después de irse no trae nada de vuelta: %s', async (_, late) => {
    for (const leave of [() => emit('SIGNED_OUT', null), () => emit('SIGNED_IN', session('otra', 'aal1'))]) {
      let answer = (_: unknown) => {}
      level('aal1'); factors([])
      mfa.enroll.mockClear(); onAuthStateChange.mockClear()
      mfa.challengeAndVerify.mockReturnValue(new Promise(resolve => { answer = resolve }))
      await render(<PlataformaPage />)
      await emit('SIGNED_IN', session('admin', 'aal1'))
      await type('123456'); await click('Activar')
      await leave()
      await act(async () => answer(late))
      expect(box.querySelector('form')).toBeNull()
      expect(text()).not.toContain('CLAVE')
      expect(mfa.enroll).toHaveBeenCalledOnce()
      expect(rpc).not.toHaveBeenCalled()
      await act(async () => root.unmount())
    }
  })

  it('un cierre que no avisó se nota al volver a la pestaña', async () => {
    await inside()
    getSession.mockResolvedValue({ data: { session: null }, error: null })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(text()).not.toContain('Cliente Uno')
    expect(reloadAt).toHaveBeenCalledOnce()
  })

  it('una respuesta que llega después del cierre no se muestra', async () => {
    let answer = (_: unknown) => {}
    level('aal2'); rpc.mockReturnValue(new Promise(resolve => { answer = resolve }))
    await render(<PlataformaPage />)
    await emit('SIGNED_OUT', null)
    await act(async () => answer({ data: [row()], error: null }))
    expect(text()).not.toContain('Cliente Uno')
  })

  it('renovar la sesión o el aviso vacío del comienzo no cambian nada', async () => {
    await inside()
    await emit('TOKEN_REFRESHED', session('admin', 'aal2'))
    await emit('INITIAL_SESSION', null)
    expect(text()).toContain('Cliente Uno')
    expect(rpc).toHaveBeenCalledOnce()
    expect(reloadAt).not.toHaveBeenCalled()
  })

  it('si la activación se abrió en otra pestaña, muestra el QR nuevo', async () => {
    level('aal1'); factors([])
    await render(<PlataformaPage />)
    mfa.challengeAndVerify.mockResolvedValue({ error: { code: 'mfa_factor_not_found' } })
    mfa.enroll.mockResolvedValue({ data: { id: 'f-otro', totp: { qr_code: 'data:,', secret: 'CLAVE NUEVA' } }, error: null })
    await type('123456'); await click('Activar')
    expect(text()).toContain('CLAVE NUEVA')
    expect(text()).toContain('ya no sirve')
  })
})

describe('SF-6 · quién llega a la pantalla', () => {
  const visit = () => proxy(new NextRequest('http://localhost/plataforma'))
  const signedIn = () => getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null })

  it('sin sesión va al ingreso', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null })
    expect((await visit()).headers.get('location')).toBe('http://localhost/login')
  })

  it('una cuenta común no entra', async () => {
    signedIn(); admins.mockResolvedValue({ data: null, error: null })
    expect((await visit()).headers.get('location')).toBe('http://localhost/role-select')
  })

  it('si no se puede comprobar no entra, y lo dice', async () => {
    signedIn(); admins.mockResolvedValue({ data: null, error: { code: 'XX000' } })
    const res = await visit()
    expect([res.status, res.headers.get('location'), res.headers.get('x-middleware-next')]).toEqual([503, null, null])
    expect(await res.text()).toContain('No se pudo comprobar tu acceso')
  })

  it('la cuenta administradora entra', async () => {
    signedIn(); admins.mockResolvedValue({ data: { user_id: 'u1' }, error: null })
    expect((await visit()).status).toBe(200)
  })

  it('/api/plataforma/acceso: sí, no, sin sesión y sin poder comprobar', async () => {
    const ask = async () => { const r = await GET(new NextRequest('http://localhost/api/plataforma/acceso')); return [r.status, (await r.json()).plataforma] }
    signedIn()
    admins.mockResolvedValueOnce({ data: { user_id: 'u1' }, error: null }); expect(await ask()).toEqual([200, true])
    admins.mockResolvedValueOnce({ data: null, error: null });              expect(await ask()).toEqual([200, false])
    admins.mockResolvedValueOnce({ data: null, error: { code: 'X' } });     expect(await ask()).toEqual([503, undefined])
    getUser.mockResolvedValue({ data: { user: null }, error: null });       expect(await ask()).toEqual([401, undefined])
  })

  it('al ingresar distingue no poder saber de no ser administrador', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockRejectedValueOnce(new Error('red'))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(Response.json({ plataforma: false }))
      .mockResolvedValueOnce(Response.json({ plataforma: true })))
    expect(await isPlatformLogin()).toBeNull()
    expect(await isPlatformLogin()).toBeNull()
    expect(await isPlatformLogin()).toBe(false)
    expect(await isPlatformLogin()).toBe(true)
  })
})
