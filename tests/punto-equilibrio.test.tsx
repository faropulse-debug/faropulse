import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PEEvolutivoChart, { transformPEData } from '@/src/components/charts/PEEvolutivoChart'
import PESemanalChart, { transformPESemanal } from '@/src/components/charts/PESemanalChart'
import PEDiarioChart, { transformPEDiario } from '@/src/components/charts/PEDiarioChart'

// jsdom no mide: alcanza con el texto que rodea al gráfico.
vi.mock('@/src/components/charts/ChartWrapper', () => ({ ChartWrapper: () => null }));

const pnl = (periodo: string, values: Record<string, number>) =>
  Object.entries(values).map(([concepto, monto]) => ({ periodo, categoria: 'X', concepto, monto }))
/** Margen 60 %: mínimo 500, operativo 1.000 y ideal 1.333 por mes. */
const NOV = pnl('2026-11', { VENTAS_NOCHE: 1200, TOTAL_COSTOS: 480, TOTAL_GASTOS: 600, SUELDOS_CARGAS: 200, ALQUILER: 100 })
const WEEKS = [
  { semana: '2026-11-02', ventas: 260, tickets: 1 }, // 4 semanas: operativo 250, ideal 333
  { semana: '2026-11-09', ventas: 10, tickets: 1 },
  { semana: '2026-12-07', ventas: 9999, tickets: 1 },
]
const DAYS = [
  { fecha: '2026-11-03', facturacion: 9999, tickets: 1 },
  { fecha: '2026-12-01', facturacion: 9999, tickets: 1 },
  { fecha: '2026-12-02', facturacion: 1, tickets: 1 },
]
const MISSING = { peMinimo: null, peOperativo: null, peIdeal: null, mc: null, status: 'sin_pnl' }

describe('RB-1 · sin P&L del mes no hay punto de equilibrio', () => {
  it('semanas', () => {
    const points = transformPESemanal(WEEKS, NOV)
    expect(points.map(p => p.status)).toEqual(['operativo', 'bajo', 'sin_pnl'])
    expect(points[2]).toMatchObject({ ventas: 9999, ...MISSING })
    expect(points[0].peOperativo).toBeCloseTo(250)
  })
  it('días', () => {
    expect(transformPEDiario(DAYS, NOV, '2026-11').map(p => p.status)).toEqual(['ideal'])
    expect(transformPEDiario(DAYS, NOV, '2026-12')).toEqual([expect.objectContaining(MISSING), expect.objectContaining(MISSING)])
  })
  it('meses: un P&L sin ventas tampoco alcanza', () => {
    const points = transformPEData([...NOV, ...pnl('2026-12', { VENTAS_NOCHE: 0, TOTAL_GASTOS: 0 })])
    expect(points.map(p => p.status)).toEqual(['operativo', 'sin_pnl'])
    expect(points[0]).toMatchObject({ ventas: 1200, name: 'Nov 26' })
    expect(points[0].peIdeal).toBeCloseTo(1333.33)
  })
})

describe('RB-1 · en pantalla', () => {
  let root: Root, container: HTMLElement
  const render = async (ui: ReactElement) => {
    root = createRoot(container)
    await act(async () => root.render(ui))
    return container.textContent!
  }
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.body.appendChild(document.createElement('div'))
  })
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals() })

  it('semanal: avisa el mes y lo saca de la cuenta', async () => {
    const text = await render(<PESemanalChart salesData={WEEKS} financialData={NOV} />)
    expect(text).toContain('Falta cargar el P&L de Dic 26')
    expect(text).toContain('Sobre Op.1/2')
    expect(text).toContain('Sobre PE Ideal (15% rent.)00% de semanas')
    expect(text).toContain('MC% prom.60.0%')
  })
  it('diario: un mes sin P&L no muestra estados', async () => {
    const text = await render(<PEDiarioChart salesData={DAYS} financialData={NOV} />)
    expect(text).toContain('Falta cargar el P&L de Dic 26')
    expect(text).toContain('Sobre Op.—')
    expect(text).not.toContain('% de días')
  })
  it('mensual: avisa los meses con ventas y sin P&L', async () => {
    const text = await render(<PEEvolutivoChart data={NOV} salesMonths={['2026-11', '2026-12']} />)
    expect(text).toContain('Falta cargar el P&L de Dic 26')
    expect(text).toContain('Sobre Op.1/1')
  })
  it('mensual: sin ningún P&L lo dice', async () => {
    expect(await render(<PEEvolutivoChart data={[]} salesMonths={['2026-12']} />)).toBe('Falta cargar el P&L')
  })
  it('con todo cargado no hay aviso', async () => {
    expect(await render(<PESemanalChart salesData={WEEKS.slice(0, 2)} financialData={NOV} />)).not.toContain('Falta')
  })
})

/** Margen 10 %: mínimo 500 y operativo 1.000 por mes, sin ideal. */
const FINO  = pnl('2026-11', { VENTAS_NOCHE: 1200, TOTAL_COSTOS: 1080, TOTAL_GASTOS: 100, SUELDOS_CARGAS: 40, ALQUILER: 10 })
const conMargen = (costos: number) => pnl('2026-11', { VENTAS_NOCHE: 1200, TOTAL_COSTOS: costos, TOTAL_GASTOS: 100, SUELDOS_CARGAS: 50 })
const SIN_IDEAL = 'Con este margen no se llega al 15% de rentabilidad, aunque vendas más'
const NO_CUBRE  = 'Con este margen, vender más no alcanza para cubrir los gastos'

describe('Margen que no alcanza · nunca es "sobre el ideal"', () => {
  it('hasta 15 %: no hay ideal, y el resto se compara igual', () => {
    expect(transformPEData(FINO)[0]).toMatchObject({ peIdeal: null, status: 'operativo' })
    expect(transformPESemanal([{ ...WEEKS[0], ventas: 9999 }, { ...WEEKS[1], ventas: 130 }], FINO).map(p => [p.status, p.peIdeal]))
      .toEqual([['operativo', null], ['minimo', null]])
    expect(transformPEDiario([DAYS[0]], FINO, '2026-11')[0]).toMatchObject({ peIdeal: null, status: 'operativo' })
  })
  it('justo 15 % no llega; apenas más, sí', () => {
    // 0,15 exacto y con el error de redondeo de los decimales (0,7 − 0,55).
    expect(transformPEData(conMargen(1020))[0].peIdeal).toBeNull()
    expect(transformPEData(pnl('2026-11', { VENTAS_NOCHE: 0.7, TOTAL_COSTOS: 0.595, TOTAL_GASTOS: 1 }))[0].peIdeal).toBeNull()
    expect(transformPEData(conMargen(1019))[0].peIdeal).toBeGreaterThan(0)
  })
  it.each([[1200, 'cero'], [1500, 'negativo']])('con costos de %i (margen %s) ninguna venta alcanza', costos => {
    const none = { peMinimo: null, peOperativo: null, peIdeal: null, status: 'bajo' }
    expect(transformPEData(conMargen(costos))[0]).toMatchObject(none)
    expect(transformPESemanal([{ ...WEEKS[0], ventas: 99999 }], conMargen(costos))[0]).toMatchObject(none)
    expect(transformPEDiario([DAYS[0]], conMargen(costos), '2026-11')[0]).toMatchObject(none)
  })

  let root: Root, container: HTMLElement
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
  })
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals() })

  const NOV_DAYS = [DAYS[0]], NOV_WEEKS = WEEKS.slice(0, 2)
  it.each([
    ['mensual', (d: typeof NOV) => <PEEvolutivoChart data={d} />],
    ['semanal', (d: typeof NOV) => <PESemanalChart salesData={NOV_WEEKS} financialData={d} />],
    ['diario',  (d: typeof NOV) => <PEDiarioChart salesData={NOV_DAYS} financialData={d} />],
  ])('%s: lo dice en pantalla y no lo cuenta sobre el ideal', async (_, chart) => {
    await act(async () => root.render(chart(FINO)))
    expect(container.textContent).toContain(`Nov 26: ${SIN_IDEAL}.`)
    expect(container.textContent).toContain('Sobre PE Ideal (15% rent.)00%')
    await act(async () => root.render(chart(conMargen(1500))))
    expect(container.textContent).toContain(`Nov 26: ${NO_CUBRE}.`)
    expect(container.textContent).toContain('Sobre PE Ideal (15% rent.)00%')
    await act(async () => root.render(chart(NOV)))
    expect(container.textContent).not.toContain('Con este margen')
  })
})
