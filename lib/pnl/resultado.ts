import type { FinancialResult } from '@/hooks/useDashboardData'

/**
 * El resultado neto del último mes con P&L cargado, o null si no hay ninguno. Un mes sin
 * ventas también cuenta: con gastos cargados, es una pérdida.
 */
export function lastPnlResult(rows: FinancialResult[]): { periodo: string; resultado: number } | null {
  const last = rows
    .filter(r => r.concepto === 'RESULTADO_NETO')
    .reduce<FinancialResult | null>((max, r) => (max && max.periodo >= r.periodo ? max : r), null)
  return last && { periodo: last.periodo, resultado: Number(last.monto) }
}
