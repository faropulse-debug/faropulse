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
