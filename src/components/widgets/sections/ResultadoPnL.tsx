'use client'

import { useAuth } from '@/hooks/useAuth'
import { useDashboardDataCtx } from '@/providers/DashboardDataProvider'
import { PNL_VIEW_ROLES } from '@/lib/authz'
import { fmtPeso } from '@/lib/format'
import { lastPnlResult } from '@/lib/pnl/resultado'

const monthName = (periodo: string) => {
  const [year, month] = periodo.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** PD-1 · Si el local ganó plata, según el último P&L cargado. */
export function ResultadoPnL() {
  const { role } = useAuth()
  const { data, isLoading } = useDashboardDataCtx()
  if (!role || !PNL_VIEW_ROLES.includes(role) || isLoading || !data) return null

  const last = lastPnlResult(data.financialResults)
  const amount = last?.resultado ?? 0
  const shown = Math.abs(amount) < 1 ? 'menos de $1' : fmtPeso(Math.round(Math.abs(amount)))
  const color = amount > 0 ? '#5a8a3c' : amount < 0 ? '#b0413a' : '#f5820a'

  return (
    <div
      role="status"
      className="mb-[18px] rounded-lg px-4 py-3"
      style={{ background: `${color}14`, border: `1px solid ${color}55`, fontFamily: 'var(--font-body)' }}
    >
      {last ? (
        <>
          <p className="m-0 text-base font-bold text-white/90">
            {amount === 0
              ? `En ${monthName(last.periodo)} el local no ganó ni perdió plata.`
              : `En ${monthName(last.periodo)} el local ${amount > 0 ? 'ganó' : 'perdió'} ${shown}.`}
          </p>
          <p className="m-0 mt-1 text-xs text-white/50">Según el último P&L cargado.</p>
        </>
      ) : (
        <p className="m-0 text-sm text-white/80">
          {data.financialResultsFailed
            ? 'No pudimos leer el P&L. Recargá la página para volver a intentar.'
            : 'Falta cargar el P&L. Sin él no se sabe si el local ganó plata.'}
        </p>
      )}
    </div>
  )
}
