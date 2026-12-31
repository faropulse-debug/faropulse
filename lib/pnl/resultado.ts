import type { FinancialResult } from '@/hooks/useDashboardData'

/**
 * El resultado neto del último mes con P&L cargado, o null si no hay ninguno. Un P&L sin
 * ventas no cuenta, igual que en el punto de equilibrio.
 */
export function lastPnlResult(rows: FinancialResult[]): { periodo: string; resultado: number } | null {
  const withSales = new Set(rows.filter(r => r.concepto === 'VENTAS_NOCHE' && Number(r.monto) > 0).map(r => r.periodo))
  const last = rows
    .filter(r => r.concepto === 'RESULTADO_NETO' && withSales.has(r.periodo))
    .reduce<FinancialResult | null>((max, r) => (max && max.periodo >= r.periodo ? max : r), null)
  return last && { periodo: last.periodo, resultado: Number(last.monto) }
}
