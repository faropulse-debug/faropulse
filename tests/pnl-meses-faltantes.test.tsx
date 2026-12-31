import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FinancialResult } from '@/hooks/useDashboardData'
import { readAllPnl } from '@/lib/pnl/leer'
import { missingPnlMonths } from '@/lib/pnl/resultado'

let ctx: { data: unknown; isLoading: boolean }
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ role: 'owner' }) }))
vi.mock('@/providers/DashboardDataProvider', () => ({ useDashboardDataCtx: () => ctx }))
import { ResultadoPnL } from '@/src/components/widgets/sections/ResultadoPnL'

const fila = (periodo: string, concepto = 'RESULTADO_NETO'): FinancialResult => ({ periodo, categoria: 'RESULTADO', concepto, monto: 10 })
const dia = (iso: string) => new Date(iso)

describe('PD-2 · meses cerrados sin P&L', () => {
  it('cuenta los huecos y los del final, no el mes en curso', () => {
    expect(missingPnlMonths([fila('2026-10'), fila('2026-08')], [], dia('2026-12-15T12:00:00Z'))).toEqual(['2026-09', '2026-11'])
  })
  it('cruza de un año a otro', () => {
    expect(missingPnlMonths([fila('2025-11')], [], dia('2026-02-10T12:00:00Z'))).toEqual(['2025-12', '2026-01'])
  })
  it('el mes cierra a la medianoche de Argentina', () => {
    expect(missingPnlMonths([fila('2026-11')], [], dia('2027-01-01T02:59:00Z'))).toEqual([])
    expect(missingPnlMonths([fila('2026-11')], [], dia('2027-01-01T03:00:00Z'))).toEqual(['2026-12'])
  })
  it('un mes con filas pero sin resultado también falta', () => {
    expect(missingPnlMonths([fila('2026-09'), fila('2026-10', 'VENTAS_NOCHE')], [], dia('2026-11-05T12:00:00Z'))).toEqual(['2026-10'])
  })
  it('pide también los meses con ventas anteriores al primer P&L', () => {
    expect(missingPnlMonths([fila('2026-11')], ['2026-09', '2026-11', '2026-12'], dia('2026-12-15T12:00:00Z'))).toEqual(['2026-09', '2026-10'])
  })
  it('al día, o sin nada cargado, no lista meses', () => {
    expect(missingPnlMonths([fila('2026-11'), fila('2026-12')], [], dia('2026-12-15T12:00:00Z'))).toEqual([])
    expect(missingPnlMonths([], [], dia('2026-12-15T12:00:00Z'))).toEqual([])
  })
})

describe('PD-2 · el aviso al lado del resultado', () => {
  let ventas: string[], failed: boolean
  const text = async (...periodos: string[]) => {
    ctx = { data: { financialResults: periodos.map(p => fila(p)), financialResultsFailed: failed, ventasMensuales: ventas.map(mes => ({ mes })) }, isLoading: false }
    const box = document.createElement('div'), r = createRoot(box)
    await act(async () => r.render(<ResultadoPnL />))
    const shown = box.textContent
    await act(async () => r.unmount())
    return shown
  }
  beforeEach(() => { ventas = []; failed = false; vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.useFakeTimers({ toFake: ['Date'], now: dia('2026-12-15T12:00:00Z') }) })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('nombra los meses', async () => {
    expect(await text('2026-10')).toContain('Falta cargar el P&L de noviembre de 2026.')
    expect(await text('2026-08', '2026-10')).toContain('Falta cargar el P&L de septiembre de 2026 y noviembre de 2026.')
  })
  it('agrupa los seguidos sin perder ningún hueco', async () => {
    expect(await text('2026-01', '2026-03', '2026-10')).toContain('Falta cargar el P&L de febrero de 2026, abril de 2026 a septiembre de 2026 y noviembre de 2026.')
  })
  it('sin ningún P&L, nombra los meses con ventas', async () => {
    ventas = ['2026-09', '2026-11']
    expect(await text()).toBe('Falta cargar el P&L. Sin él no se sabe si el local ganó plata.Falta cargar el P&L de septiembre de 2026 a noviembre de 2026.')
  })
  it('si no se pudo leer el P&L, no reclama ningún mes', async () => {
    ventas = ['2026-09']; failed = true
    expect(await text()).toBe('No pudimos leer el P&L. Recargá la página para volver a intentar.')
  })
  it('al día no avisa nada', async () => {
    expect(await text('2026-11')).not.toContain('Falta')
  })
})

describe('leer el P&L entero', () => {
  const todas = Array.from({ length: 2300 }, (_, i) => fila(`2026-${i}`))
  it('junta las páginas sin repetir ni perder filas', async () => {
    const page = vi.fn(async (from: number, to: number) => ({ data: todas.slice(from, to + 1), error: null }))
    expect((await readAllPnl(page)).data).toEqual(todas)
    expect(page.mock.calls.slice(0, 3)).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })
  it('si alguien guarda a mitad de la lectura, vuelve a leer: nunca mezcla', async () => {
    let base = todas, pedidos = 0
    const nuevas = todas.map(f => ({ ...f, monto: 99 }))
    const page = async (from: number, to: number) => { if (++pedidos === 2) base = nuevas; return { data: base.slice(from, to + 1), error: null } }
    expect((await readAllPnl(page)).data).toEqual(nuevas)
  })
  it('si no para de cambiar, falla en vez de mostrar una mezcla', async () => {
    let n = 0
    const page = async (from: number, to: number) => { n++; return { data: todas.map(f => ({ ...f, monto: n })).slice(from, to + 1), error: null } }
    expect(await readAllPnl(page)).toMatchObject({ data: null, error: expect.anything() })
  })
  it('si falla una página, falla todo', async () => {
    const page = async (from: number, to: number) => from === 0 ? { data: todas.slice(from, to + 1), error: null } : { data: null, error: { code: 'X' } }
    expect(await readAllPnl(page)).toEqual({ data: null, error: { code: 'X' } })
  })
})
