// SF-1: la página que abre quien recibe el enlace. Lo simulado es el servidor.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import InvitacionPage from '@/app/invitacion/page'
import type { InvitationInfo } from '@/lib/invitations'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const TOKEN = 'b'.repeat(64)
const VIGENTE: InvitationInfo = { estado: 'vigente', cliente: 'Grupo Demo', nombre: 'Ana', locales: [{ nombre: 'Centro', rol: 'owner' }, { nombre: 'Norte', rol: 'staff' }] }
let root: Root, box: HTMLElement, info: InvitationInfo | null, aceptar: Response, pedidos: [string, unknown][]

const text = () => box.textContent ?? ''
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)) })
const fill = (id: string, value: string) => act(async () => {
  const input = box.querySelector<HTMLInputElement>(id)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const enviar = async () => { await act(async () => box.querySelector('form')!.requestSubmit()); await settle() }
async function abrir() {
  await act(async () => root.render(<InvitacionPage />)); await settle()
}

beforeEach(() => {
  window.history.replaceState(null, '', '#' + TOKEN)
  info = VIGENTE; aceptar = Response.json({ ok: true }); pedidos = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    pedidos.push([url, JSON.parse(String(init.body))])
    if (url === '/api/invitacion/aceptar') return aceptar
    return info ? Response.json(info) : Response.json({}, { status: 503 })
  })
  box = document.body.appendChild(document.createElement('div')); root = createRoot(box)
})
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals() })

it('muestra a qué lo invitan, y acepta con la clave elegida', async () => {
  await abrir()
  expect(text()).toContain('Grupo Demo')
  expect(text()).toContain('Centro · Dueño'); expect(text()).toContain('Norte · Equipo')
  await fill('#correo', 'ana@demo.test'); await fill('#clave', 'clave-larga'); await fill('#repetir', 'clave-larga'); await enviar()
  expect(pedidos).toEqual([['/api/invitacion', { token: TOKEN }], ['/api/invitacion/aceptar', { token: TOKEN, correo: 'ana@demo.test', password: 'clave-larga' }]])
  expect(text()).toContain('Listo, ya tenés acceso.')
})

it('si las claves no son iguales, no manda nada', async () => {
  await abrir(); await fill('#correo', 'ana@demo.test'); await fill('#clave', 'clave-larga'); await fill('#repetir', 'otra-clave'); await enviar()
  expect(text()).toContain('no son iguales'); expect(pedidos).toHaveLength(1)
})

it('si el correo ya tiene cuenta, dice cómo seguir', async () => {
  aceptar = Response.json({ error: 'Ya tenés una cuenta con ese correo.' }, { status: 401 })
  await abrir()
  await fill('#correo', 'ana@demo.test'); await fill('#clave', 'otra-clave'); await fill('#repetir', 'otra-clave'); await enviar()
  expect(text()).toContain('Ya tenés una cuenta con ese correo.')
  expect(text()).toContain('¿Ya tenés cuenta y no recordás tu clave? Escribile a FaroPulse')
})

it.each([['usada', 'ya se usó'], ['vencida', 'venció'], ['no_existe', 'no sirve']] as const)('un enlace %s lo dice y no pide clave', async (estado, dice) => {
  info = { estado }; await abrir()
  expect(text()).toContain(dice); expect(box.querySelector('#clave')).toBeNull()
})

it('si no se pudo consultar, ofrece reintentar', async () => {
  info = null; await abrir()
  expect(text()).toContain('No se pudo abrir la invitación'); expect(text()).toContain('Reintentar')
})

it('si en la misma pestaña se abre otro enlace, muestra y acepta ese', async () => {
  await abrir()
  info = { ...VIGENTE, cliente: 'Otro Cliente' }
  await act(async () => { window.history.replaceState(null, '', '#' + 'd'.repeat(64)); window.dispatchEvent(new Event('hashchange')) }); await settle()
  expect(text()).toContain('Otro Cliente'); expect(text()).not.toContain('Grupo Demo')
  await fill('#correo', 'ana@demo.test'); await fill('#clave', 'clave-larga'); await fill('#repetir', 'clave-larga'); await enviar()
  expect(pedidos.at(-1)).toEqual(['/api/invitacion/aceptar', { token: 'd'.repeat(64), correo: 'ana@demo.test', password: 'clave-larga' }])
})

it('volver a un enlace ya aceptado muestra su estado, no el aviso de antes', async () => {
  await abrir(); await fill('#correo', 'ana@demo.test'); await fill('#clave', 'clave-larga'); await fill('#repetir', 'clave-larga'); await enviar()
  expect(text()).toContain('Listo, ya tenés acceso.')
  info = { estado: 'usada' }
  for (const hash of ['c'.repeat(64), TOKEN]) {
    window.history.replaceState(null, '', '#' + hash)
    await act(async () => { window.dispatchEvent(new Event('hashchange')) }); await settle()
  }
  expect(text()).toContain('ya se usó'); expect(text()).not.toContain('Listo')
})
