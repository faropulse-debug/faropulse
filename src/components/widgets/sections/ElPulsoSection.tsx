'use client'

import { useState } from 'react'
import { useDashboardDataCtx }             from '@/providers/DashboardDataProvider'
import { usePulso }                        from '@/hooks/usePulso'
import { SectionLabel }                    from '@/components/dashboard/SectionLabel'
import { PulsoCard }                       from '@/components/dashboard/PulsoCard'
import { PeriodoSelector, PERIODO_LABELS } from '@/components/dashboard/PeriodoSelector'
import { fmtMillones, fmtPeso }            from '@/lib/format'
import { monthName }                       from '@/lib/pnl/resultado'
import { perUnit, rangeLabel, todayInArgentina } from '@/lib/pulso'
import type { Periodo }                    from '@/components/dashboard/PeriodoSelector'

const AMBER = '#f5820a'

interface Props {
  locationId: string
}

export function ElPulsoSection({ locationId }: Props) {
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const { isLoading, isRefreshing } = useDashboardDataCtx()
  const { status, last, range, totals, changes } = usePulso(locationId, periodo)

  const failed = status === 'failed'
  // Mientras carga todavía no hay número: un cero se leería como "no vendiste".
  const shown = (value: number | null | undefined, format: (v: number) => string) =>
    totals && value != null ? format(value) : '—'
  const count = (v: number) => v.toLocaleString('es-AR')
  const ticketProm = totals && (perUnit(totals.ventas, totals.tickets) ?? 0)
  const ticketPorPersona = totals && perUnit(totals.ventas, totals.comensales)

  // Si el mes en curso todavía no tiene ventas, se ve el último cargado, con su nombre.
  const title = periodo === 'mes' && last && last.slice(0, 7) !== todayInArgentina().slice(0, 7)
    ? monthName(last).replace(/^./, c => c.toUpperCase())
    : PERIODO_LABELS[periodo]

  return (
    <div style={{ marginBottom: '52px' }}>
      <SectionLabel action={
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <PeriodoSelector value={periodo} onChange={setPeriodo} />
          <span style={{
            fontFamily: 'var(--font-dm-mono)', fontSize: '11px',
            color: 'rgba(255,255,255,0.3)', whiteSpace: 'nowrap',
          }}>{range && rangeLabel(periodo, range)}</span>
        </div>
      }>
        El Pulso —{' '}
        <span style={{ color: AMBER, marginLeft: '4px' }}>{title}</span>
      </SectionLabel>
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(188px, 1fr))', gap: '16px',
        opacity: (isLoading || isRefreshing) ? 0.5 : 1, transition: 'opacity 0.3s',
      }}>
        <PulsoCard failed={failed} label="Ventas"             value={shown(totals?.ventas, fmtMillones)}                       vsAnterior={changes?.ventas ?? null}           subtitle="Facturación del período" />
        <PulsoCard label="Resultado Neto"     value=""                                                      vsAnterior={0}                            tbd={true} subtitle="Disponible al cargar P&L 2026" />
        <PulsoCard failed={failed} label="Tickets (docs.)"    value={shown(totals?.tickets, count)}                            vsAnterior={changes?.tickets ?? null}          subtitle="Documentos facturados" />
        <PulsoCard failed={failed} label="Comensales Total"   value={shown(totals?.comensales, count)}                         vsAnterior={changes?.comensales ?? null}       subtitle="Personas en el período" />
        <PulsoCard failed={failed} label="Ticket Promedio"    value={shown(ticketProm, v => fmtPeso(Math.round(v)))}           vsAnterior={changes?.ticketProm ?? null}       subtitle="Facturación / documentos" />
        <PulsoCard failed={failed} label="Ticket por Persona" value={shown(ticketPorPersona, v => fmtPeso(Math.round(v)))}     vsAnterior={changes?.ticketPorPersona ?? null} subtitle="Facturación / personas" accentOverride={AMBER} />
      </div>
    </div>
  )
}
