// El Pulso con la carga real del tablero: un error no puede leerse como "$0".
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Result = { data: unknown[] | null; error: { message: string; code?: string } | null }
type Args = { p_desde: string; p_hasta: string }
const FAILED: Result = { data: null, error: { message: 'timeout' } }
const EMPTY: Result = { data: [], error: null }
let answers: Record<string, (args: Args) => Promise<Result>>
let refresh: () => Promise<{ error: unknown }>
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({
  rpc: (name: string, args: Args) => {
    const answer = (answers[name] ?? (async () => EMPTY))(args)
    // El último día hasta hoy se pide filtrado: .lte().order().limit(1)
    return Object.assign(answer, { lte: (column: string, max: string) => ({ order: () => ({ limit: async (n: number): Promise<Result> => {
      const { data, error } = await answer
      const rows = (data ?? []) as Record<string, string>[]
      return { error, data: data && rows.filter(r => r[column] <= max).sort((a, b) => b[column].localeCompare(a[column])).slice(0, n) }
    } }) }) })
  },
  auth: { refreshSession: () => refresh() },
}) }));
vi.mock('@/lib/usage', () => ({ firstNumberTimer: () => () => {}, getUsageUser: () => null, trackSessionError: () => {} }));
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { DashboardDataProvider } from '@/providers/DashboardDataProvider'
import { ElPulsoSection } from '@/src/components/widgets/sections/ElPulsoSection'

/** Ventas por día del local. La base simulada suma de acá, como get_ventas_periodo. */
let sales: Map<string, number>
const sell = (from: string, to: string, perDay: number) => {
  for (const d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    sales.set(d.toISOString().slice(0, 10), perDay)
  }
}
const days = () => [...sales.keys()].sort()
const period = async ({ p_desde, p_hasta }: Args): Promise<Result> => {
  const last = days().at(-1)
  const hasta = last ? (last < p_hasta ? last : p_hasta) : null
  const inside = hasta ? days().filter(d => d >= p_desde && d <= hasta) : []
  return { error: null, data: [{
    desde: p_desde, hasta, ventas: inside.reduce((s, d) => s + sales.get(d)!, 0),
    pedidos: inside.length * 10, comensales: inside.length * 20,
  }] }
}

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
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-16T15:00:00Z') })
  sales = new Map()
  sell('2025-12-01', '2026-06-30', 100_000)
  sell('2026-07-01', '2026-11-30', 200_000)
  sell('2026-12-01', '2026-12-16', 300_000)
  answers = {
    get_ventas_periodo: period,
    get_ventas_mensuales: async () => ({ error: null, data: [...new Set(days().map(d => d.slice(0, 7)))].map(mes => ({ mes })) }),
    get_daily_sales_full: async () => ({ error: null, data: days().map(fecha => ({ fecha })) }),
  }
  refresh = async () => ({ error: null })
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers() })

it('el mes empezado se compara con los mismos días del anterior', async () => {
  await open()
  expect(text()).toContain('01/12/2026 - 16/12/2026')
  expect(text()).toContain('Mes en curso')
  expect(text()).toContain('$4.8M')
  // 16 días a 300 mil contra 16 a 200 mil. Contra noviembre entero daría -20%.
  expect(times('50.0%')).toBe(3) // ventas, ticket promedio y ticket por persona
  expect(times('0.0%') - times('50.0%')).toBe(2) // tickets y comensales: iguales de verdad
})

it('la semana suma desde el lunes y se compara con los mismos días', async () => {
  sell('2026-12-07', '2026-12-09', 150_000)
  await open()
  await choose('Última semana')
  expect(text()).toContain('Lun 14/12/2026 - Mié 16/12/2026')
  expect(text()).toContain('$900K')
  expect(text()).toContain('100.0%')
})

it('6 meses suma 6, no toda la historia, y se compara con los 6 anteriores', async () => {
  await open()
  await choose('6 meses')
  expect(text()).toContain('01/07/2026 - 16/12/2026')
  const current = 153 * 200_000 + 16 * 300_000, previous = 167 * 100_000
  expect(text()).toContain(`$${(current / 1e6).toFixed(1)}M`)
  expect(text()).toContain(`${((current - previous) / previous * 100).toFixed(1)}%`)
})

it('si falta uno de los 6 meses anteriores, no hay porcentaje', async () => {
  for (const d of days()) if (d.startsWith('2026-03')) sales.delete(d)
  await open()
  await choose('6 meses')
  expect(text()).toContain('$35.4M')
  expect(text()).not.toContain('%')
})

it('si el mes en curso no tiene ventas, muestra el último cargado con su nombre y su fecha', async () => {
  for (const d of days()) if (d.startsWith('2026-12')) sales.delete(d)
  await open()
  expect(text()).toContain('El Pulso — Noviembre de 2026')
  expect(text()).toContain('01/11/2026 - 30/11/2026')
  expect(text()).toContain('$6.0M')
})

it('si el mes o la semana anterior no tuvo ventas, no compara con uno más viejo', async () => {
  for (const d of days()) if (d >= '2026-11-01' && d < '2026-12-14') sales.delete(d)
  await open()
  expect(text()).toContain('$900K'); expect(text()).not.toContain('%')
  await choose('Última semana')
  expect(text()).toContain('$900K'); expect(text()).not.toContain('%')
})

it('si la comparación falla, muestra las ventas sin inventar un 0%', async () => {
  answers.get_ventas_periodo = async args => args.p_hasta === '2026-11-16' ? FAILED : period(args)
  await open()
  expect(text()).toContain('$4.8M')
  expect(text()).not.toContain('%')
})

it('sin ventas de verdad, sigue mostrando cero', async () => {
  sales.clear()
  await open()
  expect(text()).toContain('$0')
  expect(text()).not.toMatch(/No se pudo cargar|%/)
})

it.each<[string, () => Promise<Result>]>([
  ['responde con error', async () => FAILED],
  ['no llega', async () => { throw new TypeError('Failed to fetch') }],
  ['vuelve sin fila, como sin acceso', async () => EMPTY],
])('si la consulta %s: lo dice en los tres períodos', async (_, answer) => {
  answers.get_ventas_periodo = answer
  await open()
  for (const label of ['Mes en curso', 'Última semana', '6 meses']) {
    await choose(label)
    expect(times('No se pudo cargar')).toBe(5)
    expect(text()).not.toMatch(/\$0|%/)
  }
})

it('si falla un solo período, los otros siguen', async () => {
  answers.get_ventas_periodo = async args => args.p_desde === '2026-12-14' ? FAILED : period(args)
  await open()
  expect(text()).not.toContain('No se pudo cargar')
  await choose('Última semana')
  expect(times('No se pudo cargar')).toBe(5)
  expect(text()).not.toMatch(/\$0|%/)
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
  answers.get_ventas_periodo = () => new Promise(() => {})
  await open()
  expect(text()).toContain('—')
  expect(text()).not.toMatch(/\$0|%/)
})

it('una venta con fecha futura no corre el corte', async () => {
  for (const d of days()) if (d > '2026-12-10') sales.delete(d)
  sell('2026-12-20', '2026-12-20', 300_000)
  await open()
  // 10 días a 300 mil contra 10 a 200 mil. Con corte hoy, día 16, daría -6%.
  expect(text()).toContain('01/12/2026 - 10/12/2026')
  expect(text()).toContain('$3.0M')
  expect(times('50.0%')).toBe(3)
})

it('con una venta futura y el mes vacío, muestra el último mes cargado', async () => {
  for (const d of days()) if (d.startsWith('2026-12')) sales.delete(d)
  sell('2026-12-20', '2026-12-20', 300_000)
  await open()
  expect(text()).toContain('El Pulso — Noviembre de 2026')
  expect(text()).toContain('$6.0M')
})

it('con una venta futura, si no se sabe el último día, lo dice', async () => {
  for (const d of days()) if (d > '2026-12-10') sales.delete(d)
  sell('2026-12-20', '2026-12-20', 300_000)
  const daily = answers.get_daily_sales_full
  let calls = 0
  answers.get_daily_sales_full = async args => calls++ ? FAILED : daily(args)
  await open()
  expect(times('No se pudo cargar')).toBe(5)
  expect(text()).not.toMatch(/\$0|%/)
})

it('al refrescar no junta la historia nueva con los importes viejos', async () => {
  const march = days().filter(d => d.startsWith('2026-03'))
  for (const d of march) sales.delete(d)
  await open()
  await choose('6 meses')
  expect(text()).not.toContain('%')

  // Se carga marzo y se vuelve a la pestaña: el tablero ya lo tiene, El Pulso todavía espera.
  for (const d of march) sales.set(d, 100_000)
  let release = () => {}
  const wait = new Promise<void>(resolve => { release = resolve })
  answers.get_ventas_periodo = async args => { await wait; return period(args) }
  await act(async () => { vi.setSystemTime(new Date('2026-12-16T18:00:00Z')); document.dispatchEvent(new Event('visibilitychange')) })
  expect(text()).toContain('$35.4M')
  expect(text()).not.toContain('%')

  await act(async () => { release(); await wait })
  const current = 153 * 200_000 + 16 * 300_000, previous = 167 * 100_000
  expect(text()).toContain(`${((current - previous) / previous * 100).toFixed(1)}%`)
})
