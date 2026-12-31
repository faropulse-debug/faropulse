import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { mfa, rpc, getUser, admins } = vi.hoisted(() => ({
  mfa: { getAuthenticatorAssuranceLevel: vi.fn(), listFactors: vi.fn(), enroll: vi.fn(), unenroll: vi.fn(), challengeAndVerify: vi.fn() },
  rpc: vi.fn(), getUser: vi.fn(), admins: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ auth: { mfa }, rpc }) }))
vi.mock('@/lib/session', () => ({ closeSession: vi.fn() }))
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

describe('SF-6 · quién llega a la pantalla', () => {
  const visit = () => proxy(new NextRequest('http://localhost/plataforma'))
  const signedIn = () => getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null })

  it('sin sesión va al ingreso', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null })
    expect((await visit()).headers.get('location')).toBe('http://localhost/login')
  })

  it('una cuenta común, o una consulta que falla, no entra', async () => {
    signedIn()
    for (const answer of [{ data: null, error: null }, { data: null, error: { code: 'XX000' } }]) {
      admins.mockResolvedValueOnce(answer)
      expect((await visit()).headers.get('location')).toBe('http://localhost/role-select')
    }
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

  it('al ingresar, si no se puede saber, sigue el camino de todos', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('red')).mockResolvedValueOnce(Response.json({ plataforma: true })))
    expect(await isPlatformLogin()).toBe(false)
    expect(await isPlatformLogin()).toBe(true)
  })
})
