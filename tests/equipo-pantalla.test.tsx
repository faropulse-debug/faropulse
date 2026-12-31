// SF-2: la pantalla del equipo. Lo simulado es la base.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TeamOverview } from '@/lib/team'

const rpc = vi.fn()
let auth: { locationId: string | null; isLoading: boolean; retry: () => void }
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }))
import EquipoPage from '@/app/dashboard/equipo/page'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const TEAM: TeamOverview = {
  cliente: 'Grupo Demo', locales: [{ id: 'l1', nombre: 'Centro' }, { id: 'l2', nombre: 'Norte' }],
  personas: [{ id: 'u1', nombre: 'Ana', correo: 'ana@demo.test', accesos: [{ local: 'l2', rol: 'owner' }, { local: 'l1', rol: 'owner' }] },
    { id: 'u2', nombre: 'Leo', correo: 'leo@demo.test', accesos: [{ local: 'l1', rol: 'staff' }] }],
  pendientes: [{ id: 'i1', nombre: 'Eva', correo: 'eva@demo.test', vencida: true, accesos: [{ local: 'l1', rol: 'staff' }] }],
}
const CAMBIO = { id: 1, fecha: '2026-12-31T15:00:00Z', persona: 'Leo', local: 'Norte', antes: 'encargado', ahora: null, quien: 'Ana' }
let root: Root, box: HTMLElement, answers: Record<string, { data: unknown; error: { code?: string; message?: string } | null }>
const text = () => box.textContent ?? ''
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)) })
const set = (selector: string, value: string) => act(async () => {
  const el = box.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
})
const click = async (label: string) => { await act(async () => { [...box.querySelectorAll('button')].find(b => b.textContent === label)!.click() }); await settle() }
const links = () => [...box.querySelectorAll<HTMLInputElement>('[aria-label="Enlace de invitación"]')].map(i => i.value.split('#')[1])

beforeEach(async () => {
  auth = { locationId: 'l1', isLoading: false, retry: vi.fn() }
  answers = { team_overview: { data: TEAM, error: null }, team_changes: { data: [CAMBIO], error: null } }
  rpc.mockReset().mockImplementation(async (name: string) => answers[name])
  box = document.body.appendChild(document.createElement('div')); root = createRoot(box)
  await act(async () => root.render(<EquipoPage />)); await settle()
})
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren() })

it('muestra quién tiene acceso, con su rol en cada local, y las invitaciones pendientes', () => {
  expect([...box.querySelectorAll('li li span')].map(s => s.textContent)).toEqual(['Centro: Dueño', 'Norte: Dueño', 'Centro: Equipo'])
  expect(text()).toContain('Eva'); expect(text()).toContain('El enlace venció.')
})

it('invita con un rol por local y no ofrece el de dueño', async () => {
  answers.team_invite = { data: 'a'.repeat(64), error: null }
  await click('Invitar a una persona')
  expect([...box.querySelectorAll('#rol-l1 option')].map(o => o.textContent)).toEqual(['Sin acceso', 'Gerente', 'Encargado', 'Equipo'])
  await set('#nombre', 'Leo'); await set('#correo', 'leo@demo.test'); await click('Crear invitación')
  expect(text()).toContain('Elegí un rol en al menos un local.')
  await set('#rol-l2', 'encargado'); await click('Crear invitación')
  expect(rpc).toHaveBeenCalledWith('team_invite', { p_name: 'Leo', p_email: 'leo@demo.test', p_access: [{ local: 'l2', rol: 'encargado' }] })
  expect(links()).toEqual(['a'.repeat(64)])
})

it('un enlace nuevo reemplaza al que estaba, y cancelar no deja ninguno', async () => {
  answers.team_renew_invitation = { data: 'b'.repeat(64), error: null }
  await click('Generar otro enlace'); await click('Generar enlace')
  answers.team_renew_invitation = { data: 'c'.repeat(64), error: null }
  await click('Generar otro enlace'); await click('Generar enlace')
  expect(links()).toEqual(['c'.repeat(64)])
  answers.team_cancel_invitation = { data: null, error: null }
  await click('Cancelar invitación')
  expect(links()).toEqual([])
})

it('un error para mostrar se muestra; uno interno, no', async () => {
  answers.team_cancel_invitation = { data: null, error: { code: 'P0001', message: 'Esa invitación ya no está pendiente.' } }
  await click('Cancelar invitación')
  expect(text()).toContain('Esa invitación ya no está pendiente.')
  answers.team_cancel_invitation = { data: null, error: { code: '42P01', message: 'relation memberships' } }
  await click('Cancelar invitación')
  expect(text()).not.toContain('relation'); expect(text()).toContain('No se pudo completar.')
})

it('si no carga, lo dice y deja reintentar', async () => {
  answers.team_overview = { data: null, error: { code: '42501' } }
  await act(async () => root.unmount()); root = createRoot(box)
  await act(async () => root.render(<EquipoPage />)); await settle()
  expect(text()).toContain('No se pudo cargar tu equipo.')
  answers.team_overview = { data: TEAM, error: null }
  await click('Reintentar'); expect(text()).toContain('Grupo Demo')
})

it('sin sesión confirmada, ofrece reintentar en vez de quedar cargando', async () => {
  auth = { locationId: null, isLoading: false, retry: vi.fn() }
  await act(async () => root.unmount()); root = createRoot(box)
  await act(async () => root.render(<EquipoPage />)); await settle()
  await click('Reintentar'); expect(auth.retry).toHaveBeenCalled()
})

it('cancelar una invitación a medio escribir no deja roles elegidos', async () => {
  await click('Invitar a una persona'); await set('#rol-l1', 'manager'); await click('Cancelar')
  await click('Invitar a una persona')
  expect(box.querySelector<HTMLSelectElement>('#rol-l1')!.value).toBe('')
})

it('cambia el rol o quita el acceso, y a un dueño no lo ofrece', async () => {
  answers.team_set_role = answers.team_remove = { data: null, error: null }
  expect([...box.querySelectorAll('button')].filter(b => b.textContent === 'Cambiar')).toHaveLength(1)
  await click('Cambiar'); await set('[aria-label="Rol de Leo en Centro"]', 'manager'); await click('Guardar')
  expect(rpc).toHaveBeenCalledWith('team_set_role', { p_location_id: 'l1', p_user_id: 'u2', p_role: 'manager' })
  await click('Cambiar'); await click('Quitar acceso')
  expect(rpc.mock.calls.map(c => c[0])).not.toContain('team_remove')
  await click('Sí, quitar')
  expect(rpc).toHaveBeenCalledWith('team_remove', { p_location_id: 'l1', p_user_id: 'u2' })
})

it('muestra qué cambió y quién lo hizo; si no carga, lo dice sin tapar el equipo', async () => {
  expect(text()).toContain('Se le quitó el acceso (era Encargado)'); expect(text()).toContain('Lo hizo Ana')
  answers.team_changes = { data: null, error: { code: 'X' } }
  await act(async () => root.unmount()); root = createRoot(box)
  await act(async () => root.render(<EquipoPage />)); await settle()
  expect(text()).toContain('No se pudieron cargar los cambios.'); expect(text()).toContain('Personas con acceso')
})
