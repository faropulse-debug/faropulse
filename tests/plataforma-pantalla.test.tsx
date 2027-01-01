// SF-6: la pantalla del administrador con el cliente real de Supabase. Lo simulado es el servidor.
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/env', () => ({ env: { supabaseUrl: 'https://prueba.supabase.co', supabaseAnonKey: 'anon' } }))
import PlataformaPage from '@/app/plataforma/page'

interface Factor { id: string; friendly_name: string; factor_type: 'totp'; status: 'verified' | 'unverified'; created_at: string }
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'X-Supabase-Api-Version': '2024-01-01' } })
const GOOD = '123456'
const ROW = { org_id: 'o1', cliente: 'Cliente Uno', location_id: 'l1', local: 'Centro', usuarios_activos: 3, ultimo_uso: null, ultima_carga: '2026-12-30T12:00:00Z', configurado: true, sin_acceso_7d: 1, errores_sesion_7d: 2 }

/** Un servidor mínimo: cuentas, dispositivos, y datos solo con la doble verificación. */
let factors: Factor[], calls: string[], next: number, isAdmin: boolean | 'falla'
/** Espera o respuesta forzada para un pedido, por su nombre. */
let hold: Record<string, Promise<Response | void>>
let validTokens: Set<string>
let duenos: object[] = [], enlaces: object[] = []
let pendientes: object[], alta: { status: number; body: unknown }, ultimaAlta: unknown
const TOKEN = 'a'.repeat(64)

const session = (aal: string) => {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'admin', aal, exp, n: next++ })}.${b64('x')}`
  validTokens.add(access_token)
  return { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: 'admin', aud: 'authenticated', email: 'a@faropulse.test', app_metadata: {}, user_metadata: {}, created_at: '', factors } }
}
async function server(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input), 'http://localhost'), method = init.method ?? 'GET'
  const path = url.pathname.replace('/auth/v1', '')
  const name = `${method} ${path}`.replace(/f\d+/, 'F')
  calls.push(name)
  const token = new Headers(init.headers).get('authorization')?.slice(7) ?? ''
  const aal2 = () => JSON.parse(atob(token.split('.')[1])).aal === 'aal2'
  const forced = await hold[name]
  if (forced) return forced
  const id = path.match(/f\d+/)?.[0]
  const body = init.body ? JSON.parse(String(init.body)) : {}
  switch (name) {
    case 'POST /token':
      if (url.searchParams.get('grant_type') === 'refresh_token') return json(200, session('aal1'))
      return body.password === 'buena' ? json(200, session('aal1')) : json(400, { code: 'invalid_credentials', msg: 'x' })
    case 'GET /api/plataforma/acceso': return isAdmin === 'falla' ? json(503, {}) : json(200, { plataforma: isAdmin })
    case 'GET /user': return json(200, session('aal1').user)
    case 'POST /logout': validTokens.clear(); return new Response(null, { status: 204 })
    case 'POST /factors': {
      const factor: Factor = { id: `f${next++}`, friendly_name: body.friendly_name, factor_type: 'totp', status: 'unverified', created_at: '2026-12-31T12:00:00Z' }
      factors = [...factors, factor]
      return json(200, { ...factor, type: 'totp', totp: { qr_code: '<svg/>', secret: `CLAVE-${factor.id}`, uri: '' } })
    }
    case 'DELETE /factors/F': factors = factors.filter(f => f.id !== id); return json(200, { id })
    case 'POST /factors/F/challenge': return factors.some(f => f.id === id) ? json(200, { id: 'c1', type: 'totp', expires_at: 0 }) : json(404, { code: 'mfa_factor_not_found', msg: 'x' })
    case 'POST /factors/F/verify':
      // El código de cada dispositivo es el suyo: el del segundo termina en 7.
      if (body.code !== (factors.find(f => f.id === id)?.friendly_name === 'Dispositivo de respaldo' ? '123457' : GOOD)) return json(422, { code: 'mfa_verification_failed', msg: 'x' })
      factors = factors.map(f => f.id === id ? { ...f, status: 'verified' } : f)
      return json(200, session('aal2'))
    case 'POST /rest/v1/rpc/platform_pending_owners': return aal2() ? json(200, pendientes) : json(403, { code: '42501' })
    case 'POST /rest/v1/rpc/platform_password_links': return aal2() ? json(200, enlaces) : json(403, { code: '42501' })
    case 'POST /rest/v1/rpc/platform_owners': return aal2() ? json(200, duenos) : json(403, { code: '42501' })
    case 'POST /rest/v1/rpc/platform_remove_owner': case 'POST /rest/v1/rpc/platform_invite_owner': case 'POST /rest/v1/rpc/platform_cancel_owner_invitation':
    case 'POST /rest/v1/rpc/platform_create_password_link': case 'POST /rest/v1/rpc/platform_create_client': case 'POST /rest/v1/rpc/platform_renew_owner_link':
      ultimaAlta = body
      return json(alta.status, alta.body)
    case 'POST /rest/v1/rpc/platform_client_status': return aal2() && validTokens.has(token) ? json(200, [ROW]) : json(403, { code: '42501' })
  }
  throw new Error('pedido inesperado: ' + name)
}

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root, box: HTMLElement
const text = () => box.textContent ?? ''
const settle = () => act(async () => { for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 0)) })
const fill = (selector: string, value: string) => act(async () => {
  const input = box.querySelector<HTMLInputElement>(selector)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const click = async (label: string) => {
  await act(async () => { [...box.querySelectorAll('button')].find(b => b.textContent === label)!.click() })
  await settle()
}
async function open() {
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
  await act(async () => root.render(<StrictMode><PlataformaPage /></StrictMode>))
}
async function signIn(password = 'buena') {
  await fill('#correo', 'a@faropulse.test'); await fill('#clave', password); await click('Ingresar')
}
const enter = async (code: string, button = 'Continuar') => { await fill('#codigo', code); await click(button) }
const device = (id: string, name: string): Factor => ({ id, friendly_name: name, factor_type: 'totp', status: 'verified', created_at: '2026-12-01T12:00:00Z' })
/** Nada de esta sesión puede quedar en el navegador. */
const stored = () => [document.cookie, ...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(Boolean)

beforeEach(() => {
  factors = []; calls = []; next = 1; isAdmin = true; hold = {}; validTokens = new Set()
  duenos = []; enlaces = []; pendientes = []; alta = { status: 200, body: TOKEN }; ultimaAlta = null
  localStorage.clear(); sessionStorage.clear()
  vi.stubGlobal('fetch', vi.fn(server))
})
afterEach(async () => {
  expect(stored()).toEqual([])
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('SF-6 · ingreso', () => {
  it('correo, clave, activación y código: recién ahí se ven los clientes', async () => {
    await open(); await signIn()
    expect(text()).toContain('Activá la doble verificación')
    expect(text()).toContain('CLAVE-')
    expect(calls.filter(c => c === 'POST /factors')).toHaveLength(1)

    await enter('000000', 'Activar')
    expect(text()).toContain('El código no es correcto')
    expect(calls.join()).not.toContain('platform_client_status')

    await enter(GOOD, 'Activar')
    expect(text()).toContain('Cliente Uno')
  })

  it('con la clave equivocada no sigue', async () => {
    await open(); await signIn('mala')
    expect(text()).toContain('no son correctos')
    expect(calls).toEqual(['POST /token'])
  })

  it('una cuenta común no llega a la doble verificación, y su sesión se cierra', async () => {
    isAdmin = false
    await open(); await signIn()
    expect(text()).toContain('no administra la plataforma')
    expect(calls).toContain('POST /logout')
    expect(calls.join()).not.toContain('factors')
  })

  it('si no se puede comprobar la cuenta, lo dice y no sigue', async () => {
    isAdmin = 'falla'
    await open(); await signIn()
    expect(text()).toContain('No se pudo ingresar')
    expect(calls.join()).not.toContain('factors')
  })

  it('sin conexión al preparar el código, se puede reintentar', async () => {
    factors = [device('f90', 'Dispositivo principal')]
    hold['GET /user'] = Promise.resolve(json(500, { code: 'unexpected_failure', msg: 'x' }))
    await open(); await signIn()
    expect(text()).toContain('No se pudo cargar')
    hold = {}
    await click('Reintentar')
    expect(text()).toContain('Ingresá tu código')
  })

  it('si la activación se abrió en otra pestaña, muestra el QR nuevo', async () => {
    await open(); await signIn()
    factors = []
    await enter(GOOD, 'Activar')
    expect(text()).toContain('ya no sirve')
    await enter(GOOD, 'Activar')
    expect(text()).toContain('Cliente Uno')
  })
})

describe('SF-6 · al salir no queda nada', () => {
  async function inside() {
    factors = [device('f90', 'Dispositivo principal')]
    await open(); await signIn(); await enter(GOOD)
    expect(text()).toContain('Cliente Uno')
  }

  it('cerrar saca los datos en el momento, conteste o no el servidor', async () => {
    await inside()
    hold['POST /logout'] = new Promise(() => {})
    await click('Cerrar sesión')
    expect(text()).not.toContain('Cliente Uno')
    expect(text()).toContain('Ingresá a la administración')
  })

  it('irse de la página saca los datos antes de que el navegador la guarde', async () => {
    await inside()
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    expect(text()).not.toContain('Cliente Uno')
    await settle()
  })

  it.each(['POST /factors/F/verify', 'POST /factors/F/challenge'])('una respuesta que llega después de cerrar no abre nada: %s', async name => {
    factors = [device('f90', 'Dispositivo principal')]
    await open(); await signIn()
    let release = () => {}
    hold[name] = new Promise<void>(resolve => { release = resolve })
    await enter(GOOD)
    await click('Cerrar sesión')
    release(); await settle()
    expect(text()).toContain('Ingresá a la administración')
    expect(calls.join()).not.toContain('platform_client_status')

    // Entra otra cuenta en la misma pestaña: sigue siendo la suya.
    hold = {}; isAdmin = false
    await signIn()
    expect(text()).toContain('no administra la plataforma')
  })

  it('una activación en curso no pasa a la cuenta que entra después', async () => {
    await open()
    let release = () => {}
    hold['GET /user'] = new Promise<void>(resolve => { release = resolve })
    await signIn(); await click('Cerrar sesión')
    hold = {}; isAdmin = false; await signIn()
    const tokens = () => vi.mocked(fetch).mock.calls.filter(([u, i]) => String(u).endsWith('/factors') && i?.method === 'POST')
    release(); await settle()
    expect(tokens()).toEqual([])
    expect(text()).not.toContain('CLAVE-')
  })
})

describe('SF-6 · si se pierde el celular', () => {
  it('avisa cuando hay uno solo, suma el de respaldo y después sirve para entrar', async () => {
    factors = [device('f90', 'Dispositivo principal')]
    await open(); await signIn(); await enter(GOOD)
    expect(text()).toContain('Tenés un solo dispositivo')
    expect([...box.querySelectorAll('button')].some(b => b.textContent === 'Quitar')).toBe(false)

    await click('Sumar un dispositivo de respaldo')
    await enter('123457', 'Activar')
    expect(text()).toContain('Dispositivo de respaldo')
    expect(text()).not.toContain('Tenés un solo dispositivo')

    await click('Cerrar sesión'); await signIn(); await enter('123457')
    expect(text()).toContain('Cliente Uno')
  })

  it('quitar el perdido pide confirmar y vuelve a pedir el código', async () => {
    factors = [device('f90', 'Dispositivo principal'), device('f91', 'Dispositivo de respaldo')]
    await open(); await signIn(); await enter('123457')
    await click('Quitar'); expect(calls).not.toContain('DELETE /factors/F')
    await click('Sí, quitar')
    expect(factors.map(f => f.id)).toEqual(['f91'])
    expect(text()).toContain('Ingresá tu código')
    expect(text()).not.toContain('Cliente Uno')
  })
})

describe('SF-1 · alta de un cliente', () => {
  const link = () => box.querySelector<HTMLInputElement>('[aria-label="Enlace de invitación"]')?.value
  async function adentro() { factors = [device('f9', 'Celular')]; await open(); await signIn(); await enter(GOOD) }
  async function completar() {
    await click('Nuevo cliente')
    await fill('#cliente', 'Grupo Demo'); await fill('[aria-label="Local 1"]', 'Centro')
    await click('+ Agregar local'); await fill('[aria-label="Local 2"]', 'Norte')
    await fill('#duenio', 'Ana'); await fill('#correo-duenio', 'ana@demo.test')
    await click('Crear cliente')
  }

  it('manda todo junto y muestra el enlace para WhatsApp', async () => {
    await adentro(); await completar()
    expect(ultimaAlta).toEqual({ p_client: 'Grupo Demo', p_locations: ['Centro', 'Norte'], p_owner_name: 'Ana', p_owner_email: 'ana@demo.test' })
    expect(link()).toBe(`${window.location.origin}/invitacion#${TOKEN}`)
    const wa = box.querySelector<HTMLAnchorElement>('a[href^="https://wa.me/"]')!
    expect(decodeURIComponent(wa.href)).toContain(`/invitacion#${TOKEN}`)
  })

  it('si la base lo rechaza, dice por qué y no pierde lo escrito', async () => {
    alta = { status: 400, body: { code: 'P0001', message: 'Ya existe un cliente con ese nombre.' } }
    await adentro(); await completar()
    expect(text()).toContain('Ya existe un cliente con ese nombre.')
    expect(box.querySelector<HTMLInputElement>('#cliente')!.value).toBe('Grupo Demo')
    expect(link()).toBeUndefined()
  })

  it('un dueño que no aceptó se ve, y se le genera otro enlace con el correo corregido', async () => {
    pendientes = [{ invitation_id: 'i1', org_id: 'o1', nombre: 'Ana', correo: 'mal@demo.test', vence: '2020-01-01T00:00:00Z', locales: 'Centro, Norte' }]
    await adentro()
    expect(text()).toContain('Ana todavía no aceptó la invitación para Centro, Norte, y el enlace venció.')
    await click('Generar otro enlace'); await click('Volver'); expect(ultimaAlta).toBeNull(); expect(text()).toContain('Cancelar invitación')
    await click('Generar otro enlace'); await fill('#correo-i1', 'ana@demo.test'); await click('Generar enlace')
    expect(ultimaAlta).toEqual({ p_invitation_id: 'i1', p_email: 'ana@demo.test' })
    expect(link()).toContain(TOKEN)
  })

  it('al generar otro enlace, el anterior desaparece de la pantalla', async () => {
    pendientes = [{ invitation_id: 'i1', org_id: 'o1', nombre: 'Ana', correo: 'mal@demo.test', vence: '2099-01-01T00:00:00Z', locales: 'Centro' }]
    await adentro(); await completar()
    alta = { status: 200, body: 'c'.repeat(64) }
    await click('Generar otro enlace'); await click('Generar enlace')
    expect(box.querySelectorAll('a[href^="https://wa.me/"]')).toHaveLength(1)
    expect(link()).toContain('c'.repeat(64))
  })
  it('suma otro dueño en los locales elegidos y cancela una invitación', async () => {
    pendientes = [{ invitation_id: 'i1', org_id: 'o1', nombre: 'Ana', correo: 'ana@demo.test', vence: '2099-01-01T00:00:00Z', locales: 'Centro' }]
    await adentro()
    await click('Sumar otro dueño'); await fill('#dueno-o1', 'Nora'); await fill('#dueno-correo-o1', 'nora@demo.test'); await click('Crear invitación')
    expect(text()).toContain('Elegí al menos un local.')
    await act(async () => box.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await click('Crear invitación')
    expect(ultimaAlta).toEqual({ p_org_id: 'o1', p_locations: ['l1'], p_name: 'Nora', p_email: 'nora@demo.test' })
    expect(link()).toContain(TOKEN)
    await click('Cancelar invitación')
    expect(ultimaAlta).toEqual({ p_invitation_id: 'i1' }); expect(link()).toBeUndefined()
  })

  it('quitar a un dueño pide confirmar, y muestra por qué no se puede', async () => {
    duenos = [{ org_id: 'o1', location_id: 'l1', user_id: 'u1', nombre: 'Ana', correo: 'ana@demo.test' }]
    alta = { status: 400, body: { code: 'P0001', message: 'Es la única persona dueña de ese local.' } }
    await adentro(); await click('Quitar')
    expect(ultimaAlta).toBeNull()
    await click('Sí, quitar')
    expect(ultimaAlta).toEqual({ p_location_id: 'l1', p_user_id: 'u1' })
    expect(text()).toContain('Es la única persona dueña de ese local.')
  })

  it('SF-17: genera un enlace para la clave, dice de quién es y muestra el registro', async () => {
    enlaces = [{ id: 'k1', fecha: '2026-12-31T15:00:00Z', persona: 'Leo', correo: 'leo@demo.test', quien: 'admin@faropulse.test', estado: 'usado' }]
    alta = { status: 200, body: { token: TOKEN, nombre: 'Eva', correo: 'eva@demo.test', locales: 'Grupo Demo: Centro' } }
    await adentro()
    expect(text()).toContain('Leo'); expect(text()).toContain('Ya lo usó'); expect(text()).toContain('Lo generó admin@faropulse.test')
    await fill('#correo-clave', 'eva@demo.test'); await click('Generar enlace de clave')
    expect(ultimaAlta).toEqual({ p_email: 'eva@demo.test' })
    expect(text()).toContain('Eva · eva@demo.test · Grupo Demo: Centro')
    expect(box.querySelector<HTMLInputElement>('[aria-label="Enlace para la clave"]')!.value).toBe(`${window.location.origin}/clave#${TOKEN}`)
    expect(decodeURIComponent(box.querySelector<HTMLAnchorElement>('a[href^="https://wa.me/"]')!.href)).toContain('vence en 24 horas')
    alta = { status: 400, body: { code: 'P0001', message: 'No hay una cuenta con ese correo.' } }
    await fill('#correo-clave', 'nadie@demo.test'); await click('Generar enlace de clave')
    expect(text()).toContain('No hay una cuenta con ese correo.')
    expect(box.querySelector('[aria-label="Enlace para la clave"]')).toBeNull()
  })
})
