'use client'

import { useState, useMemo } from 'react'
import { useDashboardDataCtx }             from '@/providers/DashboardDataProvider'
import { SectionLabel }                    from '@/components/dashboard/SectionLabel'
import { PulsoCard }                       from '@/components/dashboard/PulsoCard'
import { PeriodoSelector, PERIODO_LABELS } from '@/components/dashboard/PeriodoSelector'
import { fmtMillones, fmtPeso }            from '@/lib/format'
import { prevMonthOf }                     from '@/src/lib/franja-helpers'
import type { Periodo }                    from '@/components/dashboard/PeriodoSelector'

// ─── Types ────────────────────────────────────────────────────────────────────

interface PulsoDatos {
  ventas:           number
  resultadoNeto:    number | null
  tickets:          number
  comensalesTotal:  number
  ticketProm:       number
  ticketPorPersona: number | null
  vsAnterior:       { ventas: number | null; tickets: number | null }
}

// ─── Empty fallback (loading / no data) ──────────────────────────────────────

const EMPTY: Record<Periodo, PulsoDatos> = {
  semana: { ventas: 0, resultadoNeto: null, tickets: 0, comensalesTotal: 0, ticketProm: 0, ticketPorPersona: null, vsAnterior: { ventas: 0, tickets: 0 } },
  mes:    { ventas: 0, resultadoNeto: null, tickets: 0, comensalesTotal: 0, ticketProm: 0, ticketPorPersona: null, vsAnterior: { ventas: 0, tickets: 0 } },
  '6m':   { ventas: 0, resultadoNeto: null, tickets: 0, comensalesTotal: 0, ticketProm: 0, ticketPorPersona: null, vsAnterior: { ventas: 0, tickets: 0 } },
}

const AMBER = '#f5820a'

// ─── Date range helpers ───────────────────────────────────────────────────────

function pad(n: number) { return String(n).padStart(2, '0') }

function dateRangeLabel(periodo: Periodo): string {
  const now   = new Date()
  const day   = now.getDate()
  const month = now.getMonth()      // 0-based
  const year  = now.getFullYear()

  if (periodo === 'semana') {
    // Monday of the current ISO week
    const dow     = now.getDay() === 0 ? 7 : now.getDay() // Sun=7
    const mon     = new Date(now)
    mon.setDate(day - (dow - 1))
    const sun     = new Date(mon)
    sun.setDate(mon.getDate() + 6)
    const fmt = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
    return `Lun ${fmt(mon)} - Dom ${fmt(sun)}`
  }

  if (periodo === 'mes') {
    const last = new Date(year, month + 1, 0).getDate()  // last day of month
    return `01/${pad(month + 1)}/${year} - ${pad(last)}/${pad(month + 1)}/${year}`
  }

  // 6m: from 6 months ago (first day) to current month
  const start = new Date(year, month - 5, 1)
  const sm    = pad(start.getMonth() + 1)
  const sy    = start.getFullYear()
  return `${sm}/${sy} - ${pad(month + 1)}/${year}`
}

/** El lunes de la semana anterior, 'YYYY-MM-DD'. */
function prevWeekOf(monday: string): string {
  const date = new Date(`${monday.slice(0, 10)}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 7)
  return date.toISOString().slice(0, 10)
}

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  locationId: string
}

export function ElPulsoSection({ locationId: _locationId }: Props) {
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const { data: liveData, error, isLoading, isRefreshing } = useDashboardDataCtx()

  const datosPorPeriodo = useMemo((): Record<Periodo, PulsoDatos> => {
    // Sin datos no se muestran estos ceros: ver `failed` y `shown` más abajo.
    if (!liveData) return EMPTY

    // Sin base de comparación no hay porcentaje: null, no 0%.
    const pct = (a: number, b: number) => b > 0 ? ((a - b) / b) * 100 : null
    const n   = (v: number | string) => Number(v)

    const semV = liveData.ventasDiarias.reduce((s, d) => s + n(d.ventas), 0)
    const semT = liveData.ventasDiarias.reduce((s, d) => s + n(d.tickets), 0)
    const semC = liveData.ventasDiarias.reduce((s, d) => s + n(d.comensales), 0)

    // A3: real vsAnterior from weekly series — last ISO week vs the one before it
    // Si esa serie falló no hay comparación: null, no 0%.
    const semOk   = !liveData.ventasFailed.semanales
    const semAct  = liveData.ventasSemanales.at(-1)
    // Un período sin ventas no trae fila: la anterior de la lista puede ser de mucho antes.
    const semPrev = semAct && liveData.ventasSemanales.find(s => s.semana.slice(0, 10) === prevWeekOf(semAct.semana))

    const mes     = liveData.ventasMensuales.at(-1)
    const prevMes = mes && liveData.ventasMensuales.find(m => m.mes === prevMonthOf(mes.mes))
    // A4: no current month data → 0, not 82M mock
    const mesV = mes     ? n(mes.ventas)     : 0
    const mesT = mes     ? n(mes.tickets)    : 0
    const mesC = mes     ? n(mes.comensales) : 0
    const prevMesV = prevMes ? n(prevMes.ventas)  : 0
    const prevMesT = prevMes ? n(prevMes.tickets) : 0

    const s6V = liveData.ventasMensuales.reduce((s, d) => s + n(d.ventas), 0)
    const s6T = liveData.ventasMensuales.reduce((s, d) => s + n(d.tickets), 0)
    const s6C = liveData.ventasMensuales.reduce((s, d) => s + n(d.comensales), 0)
    const half        = Math.floor(liveData.ventasMensuales.length / 2)
    const secondHalfV = liveData.ventasMensuales.slice(half).reduce((s, d) => s + n(d.ventas), 0)
    const firstHalfV  = liveData.ventasMensuales.slice(0, half).reduce((s, d) => s + n(d.ventas), 0)
    const secondHalfT = liveData.ventasMensuales.slice(half).reduce((s, d) => s + n(d.tickets), 0)
    const firstHalfT  = liveData.ventasMensuales.slice(0, half).reduce((s, d) => s + n(d.tickets), 0)

    return {
      semana: {
        ventas:           semV,
        resultadoNeto:    null,
        tickets:          semT,
        comensalesTotal:  semC,
        ticketProm:       semT > 0 ? semV / semT : 0,
        ticketPorPersona: semC > 0 ? semV / semC : null,
        vsAnterior: {
          ventas:  semOk && semAct && semPrev ? pct(n(semAct.ventas),  n(semPrev.ventas))  : null,
          tickets: semOk && semAct && semPrev ? pct(n(semAct.tickets), n(semPrev.tickets)) : null,
        },
      },
      mes: {
        ventas:           mesV,
        resultadoNeto:    null,
        tickets:          mesT,
        comensalesTotal:  mesC,
        ticketProm:       mesT > 0 ? mesV / mesT : 0,
        ticketPorPersona: mesC > 0 ? mesV / mesC : null,
        vsAnterior: {
          ventas:  pct(mesV, prevMesV),
          tickets: pct(mesT, prevMesT),
        },
      },
      '6m': {
        ventas:           s6V,
        resultadoNeto:    null,
        tickets:          s6T,
        comensalesTotal:  s6C,
        ticketProm:       s6T > 0 ? s6V / s6T : 0,
        ticketPorPersona: s6C > 0 ? s6V / s6C : null,
        vsAnterior: {
          ventas:  pct(secondHalfV, firstHalfV),
          tickets: pct(secondHalfT, firstHalfT),
        },
      },
    }
  }, [liveData])

  const datos = datosPorPeriodo[periodo]
  // La semana sale de las ventas diarias; el mes y los 6 meses, de las mensuales.
  const failed = liveData
    ? periodo === 'semana' ? liveData.ventasFailed.diarias : liveData.ventasFailed.mensuales
    : Boolean(error)
  // Mientras carga todavía no hay número: un cero se leería como "no vendiste".
  const shown = (value: string) => liveData ? value : '—'
  const vs    = (value: number | null) => liveData ? value : null
  // Estas tarjetas todavía no calculan su comparación. Sin período anterior, tampoco muestran el 0%.
  const sinCalcular = datos.vsAnterior.ventas === null ? null : vs(0)

  return (
    <div style={{ marginBottom: '52px' }}>
      <SectionLabel action={
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <PeriodoSelector value={periodo} onChange={setPeriodo} />
          <span style={{
            fontFamily: 'var(--font-dm-mono)', fontSize: '11px',
            color: 'rgba(255,255,255,0.3)', whiteSpace: 'nowrap',
          }}>{dateRangeLabel(periodo)}</span>
        </div>
      }>
        El Pulso —{' '}
        <span style={{ color: AMBER, marginLeft: '4px' }}>{PERIODO_LABELS[periodo]}</span>
      </SectionLabel>
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(188px, 1fr))', gap: '16px',
        opacity: (isLoading || isRefreshing) ? 0.5 : 1, transition: 'opacity 0.3s',
      }}>
        <PulsoCard failed={failed} label="Ventas"             value={shown(fmtMillones(datos.ventas))}                     vsAnterior={vs(datos.vsAnterior.ventas)}  subtitle="Facturación del período" />
        <PulsoCard label="Resultado Neto"     value=""                                                      vsAnterior={0}                            tbd={true} subtitle="Disponible al cargar P&L 2026" />
        <PulsoCard failed={failed} label="Tickets (docs.)"    value={shown(datos.tickets.toLocaleString('es-AR'))}         vsAnterior={vs(datos.vsAnterior.tickets)} subtitle="Documentos facturados" />
        <PulsoCard failed={failed} label="Comensales Total"   value={shown(datos.comensalesTotal.toLocaleString('es-AR'))} vsAnterior={sinCalcular}                        subtitle="Personas en el período" />
        <PulsoCard failed={failed} label="Ticket Promedio"    value={shown(fmtPeso(Math.round(datos.ticketProm)))}         vsAnterior={sinCalcular}                        subtitle="Facturación / documentos" />
        <PulsoCard failed={failed} label="Ticket por Persona" value={datos.ticketPorPersona ? fmtPeso(Math.round(datos.ticketPorPersona)) : '—'} vsAnterior={sinCalcular} subtitle="Facturación / personas" accentOverride={AMBER} />
      </div>
    </div>
  )
}
