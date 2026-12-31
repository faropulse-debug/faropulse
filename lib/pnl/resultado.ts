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

/**
 * Los meses cerrados sin P&L, desde el primero que se cargó. Un mes sin ventas también falta:
 * los gastos fijos corren igual. El mes en curso todavía no cerró, y no se pide.
 */
export function missingPnlMonths(rows: FinancialResult[], now = new Date()): string[] {
  const loaded = new Set(rows.filter(r => r.concepto === 'RESULTADO_NETO').map(r => r.periodo))
  const first = [...loaded].sort()[0]
  if (!first) return []
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit' }).formatToParts(now)
  const part = (type: string) => parts.find(p => p.type === type)!.value
  const current = `${part('year')}-${part('month')}`

  const missing: string[] = []
  let [year, month] = first.split('-').map(Number)
  for (let p = first; p < current;) {
    if (!loaded.has(p)) missing.push(p)
    if (++month > 12) { month = 1; year++ }
    p = `${year}-${String(month).padStart(2, '0')}`
  }
  return missing
}
