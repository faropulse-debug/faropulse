/** Punto de equilibrio: la cuenta, los estados y el aviso que comparten los tres gráficos. */

export interface FinancialRow {
  periodo:   string   // "2025-03"
  categoria: string
  concepto:  string
  monto:     number
}

/** Un punto de equilibrio en null no se alcanza vendiendo más: el margen no da. */
export interface PEValues { peMinimo: number | null; peOperativo: number | null; peIdeal: number | null; mc: number }

/** Rentabilidad que define el punto de equilibrio ideal. */
const RENTABILIDAD_IDEAL = 0.15
const llegaAlIdeal = (mc: number) => mc - RENTABILIDAD_IDEAL > 1e-9

/** Qué no se puede alcanzar con ese margen de contribución, o null si no hay límite. */
export function marginLimit(mc: number | null): string | null {
  if (mc === null || llegaAlIdeal(mc)) return null
  return mc > 0
    ? 'Con este margen no se llega al 15% de rentabilidad, aunque vendas más'
    : 'Con este margen, vender más no alcanza para cubrir los gastos'
}

/** Sin P&L del mes no hay punto de equilibrio: los valores faltan, no son cero. */
export type PEFields =
  | (PEValues & { status: 'ideal' | 'operativo' | 'minimo' | 'bajo' })
  | { [K in keyof PEValues]: null } & { status: 'sin_pnl' }
export type PEStatus = PEFields['status']

export const PE_STATUSES = ['bajo', 'minimo', 'operativo', 'ideal'] as const

export const STATUS_COLOR: Record<PEStatus, string> = {
  bajo:      '#ef4444',
  minimo:    '#f59e0b',
  operativo: '#f5820a',
  ideal:     '#22c55e',
  sin_pnl:   '#8a8a94',
}

export const STATUS_LABEL: Record<PEStatus, string> = {
  bajo:      'Bajo PE Mínimo',
  minimo:    'Sobre PE Mínimo',
  operativo: 'Sobre PE Operativo',
  ideal:     'Sobre PE Ideal (15% rent.)',
  sin_pnl:   'Falta cargar el P&L',
}

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

/** "2025-03" → "Mar 25" */
export function periodLabel(periodo: string): string {
  const [y, m] = periodo.split('-')
  return `${MONTHS[Number(m) - 1] ?? m} ${y.slice(2)}`
}

/**
 * Punto de equilibrio de cada mes con P&L cargado, dividido por las semanas o los días del
 * mes. Un mes sin ventas en el P&L no está: sin ellas no hay margen con qué calcularlo.
 */
export function buildPELookup(rows: FinancialRow[], partsOf: (year: number, month: number) => number = () => 1) {
  const byPeriod = new Map<string, Record<string, number>>()
  for (const row of rows) {
    if (!byPeriod.has(row.periodo)) byPeriod.set(row.periodo, {})
    byPeriod.get(row.periodo)![row.concepto] = Number(row.monto)
  }

  const lookup = new Map<string, PEValues & { ventas: number }>()
  for (const [periodo, d] of byPeriod) {
    const ventas = d['VENTAS_NOCHE'] || 0
    if (ventas <= 0) continue
    const [yr, mo] = periodo.split('-').map(Number)
    const parts    = partsOf(yr, mo)

    const totalGastos = d['TOTAL_GASTOS']   || 0
    const sueldos     = d['SUELDOS_CARGAS'] || 0
    const liq         = d['LIQ_FINAL']      || 0
    const alquiler    = d['ALQUILER']       || 0
    const regalias    = d['REGALIAS']       || 0

    // MC% = (VENTAS_NOCHE - TOTAL_COSTOS) / VENTAS_NOCHE
    const mc = (ventas - (d['TOTAL_COSTOS'] || 0)) / ventas
    lookup.set(periodo, {
      ventas,
      mc,
      peMinimo:    mc > 0 ? (sueldos + liq + alquiler) / mc / parts : null,
      peOperativo: mc > 0 ? totalGastos / mc / parts                : null,
      peIdeal:     llegaAlIdeal(mc) ? (totalGastos + regalias) / (mc - RENTABILIDAD_IDEAL) / parts : null,
    })
  }
  return lookup
}

export function comparePE(ventas: number, pe: PEValues | undefined): PEFields {
  if (!pe) return { peMinimo: null, peOperativo: null, peIdeal: null, mc: null, status: 'sin_pnl' }
  const { peMinimo, peOperativo, peIdeal, mc } = pe
  const llega = (meta: number | null) => meta !== null && ventas >= meta
  return {
    peMinimo, peOperativo, peIdeal, mc,
    status: llega(peIdeal) ? 'ideal' : llega(peOperativo) ? 'operativo' : llega(peMinimo) ? 'minimo' : 'bajo',
  }
}

/** Meses con ventas y sin P&L, sin repetir y en orden. */
export function missingPeriods(points: { periodo: string; status: PEStatus }[]): string[] {
  return [...new Set(points.filter(p => p.status === 'sin_pnl').map(p => p.periodo))].sort()
}

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="rounded-lg px-3 py-2 mb-4 text-xs"
      style={{ background: 'rgba(245,130,10,0.08)', border: '1px solid rgba(245,130,10,0.25)', color: '#f5b26b' }}
    >
      {children}
    </div>
  )
}

const periodList = (periodos: string[]) => periodos.length > 3
  ? `${periodos.length} meses, hasta ${periodLabel(periodos[periodos.length - 1])}`
  : periodos.map(periodLabel).join(', ')

/** Aviso de los meses que no entran en la cuenta. No dibuja nada si no falta ninguno. */
export function FaltaPnL({ periodos }: { periodos: string[] }) {
  if (periodos.length === 0) return null
  return <Aviso>Falta cargar el P&L de {periodList(periodos)}. Sin él no hay punto de equilibrio, y no se cuenta en los totales.</Aviso>
}

/** Aviso de los meses en los que el margen no alcanza, uno por cada motivo. */
export function LimiteMargen({ points }: { points: { periodo: string; mc: number | null }[] }) {
  const byLimit = new Map<string, Set<string>>()
  for (const { periodo, mc } of points) {
    const limit = marginLimit(mc)
    if (limit) byLimit.set(limit, (byLimit.get(limit) ?? new Set()).add(periodo))
  }
  return [...byLimit].map(([limit, periodos]) => (
    <Aviso key={limit}>{periodList([...periodos].sort())}: {limit}.</Aviso>
  ))
}
