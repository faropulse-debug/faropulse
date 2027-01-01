// SF-17: la página para elegir otra clave. Lo simulado es el servidor.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ClavePage from '@/app/clave/page'
import ForgotPasswordPage from '@/app/forgot-password/page'
import type { PasswordLinkInfo } from '@/lib/password-links'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const TOKEN = 'b'.repeat(64)
let root: Root, box: HTMLElement, info: PasswordLinkInfo | null, cambiar: Response | Error, pedidos: [string, unknown][]
const text = () => box.textContent ?? ''
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)) })
const fill = (id: string, value: string) => act(async () => {
  const input = box.querySelector<HTMLInputElement>(id)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
async function enviar(clave = 'clave-nueva', repetir = clave) {
  await fill('#correo', 'eva@demo.test'); await fill('#clave', clave); await fill('#repetir', repetir)
  await act(async () => box.querySelector('form')!.requestSubmit()); await settle()
}
const abrir = async () => { await act(async () => root.render(<ClavePage />)); await settle() }

beforeEach(() => {
  window.history.replaceState(null, '', '#' + TOKEN)
  info = { estado: 'vigente', nombre: 'Eva' }; cambiar = Response.json({ ok: true }); pedidos = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    pedidos.push([url, JSON.parse(String(init.body))])
    if (url === '/api/clave/cambiar') { if (cambiar instanceof Error) throw cambiar; return cambiar }
    return info ? Response.json(info) : Response.json({}, { status: 503 })
  })
  box = document.body.appendChild(document.createElement('div')); root = createRoot(box)
})
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals() })

it('cambia la clave y manda a ingresar', async () => {
  await abrir(); expect(text()).toContain('Hola, Eva'); await enviar()
  expect(pedidos).toEqual([['/api/clave', { token: TOKEN }], ['/api/clave/cambiar', { token: TOKEN, correo: 'eva@demo.test', password: 'clave-nueva' }]])
  expect(text()).toContain('Listo, tu clave cambió.')
  expect(box.querySelector('a')!.getAttribute('href')).toBe('/login')
})

it('si las claves no son iguales, no manda nada', async () => {
  await abrir(); await enviar('clave-nueva', 'otra-clave')
  expect(text()).toContain('no son iguales'); expect(pedidos).toHaveLength(1)
})

it('un rechazo se muestra, y sin respuesta dice cómo seguir', async () => {
  cambiar = Response.json({ error: 'Ese no es el correo de la cuenta.' }, { status: 403 })
  await abrir(); await enviar(); expect(text()).toContain('Ese no es el correo de la cuenta.')
  cambiar = new Error('red'); await enviar(); expect(text()).toContain('Probá ingresar con la clave nueva.')
})

it.each([['usada', 'ya se usó'], ['vencida', 'venció'], ['no_existe', 'no sirve']] as const)('un enlace %s lo dice y no pide clave', async (estado, dice) => {
  info = { estado }; await abrir()
  expect(text()).toContain(dice); expect(box.querySelector('input')).toBeNull()
})

it('si no carga, deja reintentar', async () => {
  info = null; await abrir(); expect(text()).toContain('No se pudo abrir el enlace')
  info = { estado: 'vigente', nombre: 'Eva' }
  await act(async () => box.querySelector('button')!.click()); await settle(); expect(text()).toContain('Hola, Eva')
})

it('"Olvidé mi clave" dice a quién pedirle el enlace, y no pide el correo', async () => {
  await act(async () => root.render(<ForgotPasswordPage />))
  expect(text()).toContain('Escribile a FaroPulse'); expect(box.querySelector('input')).toBeNull()
})
