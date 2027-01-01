// El Pulso con la carga real del tablero: un error no puede leerse como "$0".
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Result = { data: unknown[] | null; error: { message: string; code?: string } | null }
const FAILED: Result = { data: null, error: { message: 'timeout' } }
const EMPTY: Result = { data: [], error: null }
let answers: Record<string, () => Promise<Result>>
let refresh: () => Promise<{ error: unknown }>
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({
  rpc: (name: string) => (answers[name] ?? (async () => EMPTY))(),
  auth: { refreshSession: () => refresh() },
}) }));
vi.mock('@/lib/usage', () => ({ firstNumberTimer: () => () => {}, getUsageUser: () => null, trackSessionError: () => {} }));
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { DashboardDataProvider } from '@/providers/DashboardDataProvider'
import { ElPulsoSection } from '@/src/components/widgets/sections/ElPulsoSection'

const row = (ventas: number) => ({ ventas, tickets: 10, comensales: 20 })
const ok = (...ventas: number[]) => async (): Promise<Result> => ({ data: ventas.map(row), error: null })
const meses = (...filas: [string, number][]) => async (): Promise<Result> => ({ data: filas.map(([mes, v]) => ({ mes, ...row(v) })), error: null })
const semanas = (...filas: [string, number][]) => async (): Promise<Result> => ({ data: filas.map(([semana, v]) => ({ semana, ...row(v) })), error: null })
let root: Root, container: HTMLElement
const text = () => container.textContent!
const times = (what: string) => text().split(what).length - 1
async function open() {
  await act(async () => root.render(<DashboardDataProvider locationId="l1"><ElPulsoSection locationId="l1" /></DashboardDataProvider>))
}
async function choose(label: string) {
  const button = [...container.querySelectorAll('button')].find(b => b.textContent!.trim() === label)!
  await act(async () => button.click())
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  answers = { get_ventas_semana: ok(3_000_000), get_ventas_semanales: semanas(['2026-12-21', 2_000_000], ['2026-12-28', 3_000_000]), get_ventas_mensuales: meses(['2026-11', 8_000_000], ['2026-12', 9_000_000]) }
  refresh = async () => ({ error: null })
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals() })

it('con datos muestra los números', async () => {
  await open()
  expect(text()).toContain('$9')
  expect(text()).not.toContain('No se pudo cargar')
})

it('sin ventas de verdad, sigue mostrando cero', async () => {
  answers.get_ventas_mensuales = async () => EMPTY
  await open()
  expect(text()).toContain('$0')
  expect(text()).not.toContain('No se pudo cargar')
})

it.each<[string, () => Promise<Result>]>([
  ['responde con error', async () => FAILED],
  ['no llega', async () => { throw new TypeError('Failed to fetch') }],
])('si la consulta mensual %s: lo dice en el mes y en los 6 meses, y la semana sigue', async (_, answer) => {
  answers.get_ventas_mensuales = answer
  await open()
  expect(times('No se pudo cargar')).toBe(5)
  expect(text()).not.toMatch(/\$0|%/)
  await choose('Última semana')
  expect(text()).not.toContain('No se pudo cargar')
  expect(text()).toContain('$3')
  await choose('6 meses')
  expect(times('No se pudo cargar')).toBe(5)
})

it('si falla la diaria, lo dice en la semana y no en el mes', async () => {
  answers.get_ventas_semana = async () => FAILED
  await open()
  expect(text()).not.toContain('No se pudo cargar')
  await choose('Última semana')
  expect(times('No se pudo cargar')).toBe(5)
  expect(text()).not.toMatch(/\$0|%/)
})

it('si falla la comparación semanal, muestra las ventas sin inventar un 0%', async () => {
  answers.get_ventas_semanales = async () => FAILED
  await open()
  await choose('Última semana')
  expect(text()).toContain('$3')
  expect(text()).not.toContain('%')
})

it('compara con el mes y la semana anteriores', async () => {
  await open()
  expect(text()).toContain('12.5%')
  await choose('Última semana')
  expect(text()).toContain('50.0%')
})

it('si el mes o la semana anterior no tuvo ventas, no compara con uno más viejo', async () => {
  answers.get_ventas_mensuales = meses(['2026-10', 1_000_000], ['2026-12', 3_000_000])
  answers.get_ventas_semanales = semanas(['2026-12-14', 1_000_000], ['2026-12-28', 3_000_000])
  await open()
  expect(text()).toContain('$3'); expect(text()).not.toContain('%')
  await choose('Última semana')
  expect(text()).toContain('$3'); expect(text()).not.toContain('%')
})

it('con la sesión cortada, aunque el reintento vuelva vacío y sin error', async () => {
  let calls = 0
  answers = { get_ventas_mensuales: async () => calls++ ? EMPTY : { data: null, error: { message: 'JWT expired', code: 'PGRST301' } } }
  refresh = async () => ({ error: { message: 'red' } })
  await open()
  expect(times('No se pudo cargar')).toBe(5)
  expect(text()).not.toContain('$0')
})

it('mientras carga no muestra ceros', async () => {
  answers.get_ventas_mensuales = () => new Promise(() => {})
  await open()
  expect(text()).toContain('—')
  expect(text()).not.toMatch(/\$0|%/)
})
