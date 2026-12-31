import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FinancialResult } from '@/hooks/useDashboardData'

let role: string | null, ctx: { data: unknown; isLoading: boolean }
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ role }) }));
vi.mock('@/providers/DashboardDataProvider', () => ({ useDashboardDataCtx: () => ctx }));

import { buildPlainConclusion } from '@/src/components/widgets/sections/EstadoNegocioSection'
import { ResultadoPnL } from '@/src/components/widgets/sections/ResultadoPnL'

const pnl = (periodo: string, resultado: number, ventas = 1000): FinancialResult[] => [
  { periodo, categoria: 'VENTAS', concepto: 'VENTAS_NOCHE', monto: ventas },
  { periodo, categoria: 'RESULTADO', concepto: 'RESULTADO_NETO', monto: resultado },
]

describe('PD-1 · el Resumen dice si el local ganó plata', () => {
  let container: HTMLElement
  const text = async (rows: FinancialResult[], failed = false) => {
    ctx = { data: { financialResults: rows, financialResultsFailed: failed, ventasMensuales: [] }, isLoading: false }
    const root = createRoot(container)
    await act(async () => root.render(<ResultadoPnL />))
    const shown = container.textContent
    await act(async () => root.unmount())
    return shown
  }
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    // Fija: con el paso de los meses aparecería el aviso de P&L sin cargar.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T12:00:00Z') })
    role = 'owner'
    container = document.createElement('div')
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('usa el último P&L cargado, venga en el orden que venga, y muestra su mes', async () => {
    expect(await text([...pnl('2026-11', 1234567.4), ...pnl('2026-10', -5)]))
      .toBe('En noviembre de 2026 el local ganó $1.234.567.Según el último P&L cargado.')
  })
  it('una pérdida se dice como pérdida', async () => {
    expect(await text(pnl('2026-01', -2500))).toContain('En enero de 2026 el local perdió $2.500.')
  })
  it('en cero, ni ganó ni perdió', async () => {
    expect(await text(pnl('2026-01', 0))).toContain('el local no ganó ni perdió plata.')
  })
  it('los centavos no cambian una pérdida por un empate', async () => {
    expect(await text(pnl('2026-01', -0.3))).toContain('el local perdió menos de $1.')
    expect(await text(pnl('2026-01', 0.3))).toContain('el local ganó menos de $1.')
  })
  it('sin P&L lo dice', async () => {
    expect(await text([])).toBe('Falta cargar el P&L. Sin él no se sabe si el local ganó plata.')
  })
  it('un mes sin ventas y con gastos es una pérdida: no se muestra la ganancia de uno anterior', async () => {
    expect(await text(pnl('2026-11', -200, 0))).toContain('En noviembre de 2026 el local perdió $200.')
    expect(await text([...pnl('2026-10', 500), ...pnl('2026-11', -200, 0)])).toContain('En noviembre de 2026 el local perdió $200.')
  })
  it('si no se pudo leer, no dice que falta cargarlo', async () => {
    expect(await text([], true)).toBe('No pudimos leer el P&L. Recargá la página para volver a intentar.')
  })
  it.each([['owner', true], ['manager', true], ['super_admin', true], ['encargado', false], ['staff', false], [null, false]])(
    'rol %s: %s', async (r, sees) => {
      role = r
      expect((await text(pnl('2026-11', 10))) !== '').toBe(sees)
    })
})

it('el Resumen habla de facturación por pedido, no de lo que deja', () => {
  const period = (pedidos: number) => ({ desde: '2026-11-01', hasta: '2026-11-30', ventas: 0, pedidos, comensales: 0 })
  expect(buildPlainConclusion(period(103), period(100), 1500, 1000)).toContain('cada pedido factura $500 más.')
  expect(buildPlainConclusion(period(103), period(100), 1000, 1500)).toContain('cada pedido factura $500 menos.')
  expect(buildPlainConclusion(period(130), period(100), 1000, 1000)).toContain('Cada pedido factura prácticamente lo mismo.')
})
