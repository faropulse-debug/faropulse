'use client'

import { useEffect, useState } from 'react'
import type { DashboardData } from '@/hooks/useDashboardData'
import { useDashboardDataCtx } from '@/providers/DashboardDataProvider'
import { getSupabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import {
  hasFullPrevious, pulsoChanges, pulsoRanges, todayInArgentina,
  type DayRange, type PulsoChanges, type PulsoPeriod, type PulsoRange, type PulsoTotals,
} from '@/lib/pulso'

const PERIODS: PulsoPeriod[] = ['semana', 'mes', '6m']

interface PeriodRow { hasta: string | null; ventas: number; pedidos: number; comensales: number }
interface Loaded {
  locationId: string
  /** El último día con ventas, o null si el local todavía no tiene. */
  last: string | null
  ranges: Record<PulsoPeriod, PulsoRange>
  current: Record<PulsoPeriod, PulsoTotals | null>
  previous: Record<PulsoPeriod, PulsoTotals | null>
  /** Se decide con la misma carga del tablero que pidió los números: mezclar dos daría un porcentaje falso. */
  canCompare: Record<PulsoPeriod, boolean>
}

type History = Pick<DashboardData, 'dailyFull' | 'ventasMensuales'>

export interface PulsoView {
  status: 'loading' | 'failed' | 'ok'
  last: string | null
  range: PulsoRange | null
  totals: PulsoTotals | null
  changes: PulsoChanges | null
}

/** Con acceso al local siempre vuelve una fila: sin fila o con error no se sabe, y no es $0. */
async function readPeriod(locationId: string, range: DayRange): Promise<PeriodRow | null> {
  try {
    const { data, error } = await getSupabase().rpc('get_ventas_periodo', {
      p_location_id: locationId, p_desde: range.from, p_hasta: range.to,
    })
    if (error) logger.warn('[usePulso] get_ventas_periodo:', error.message)
    return error ? null : (data as PeriodRow[] | null)?.[0] ?? null
  } catch (error) {
    logger.warn('[usePulso] get_ventas_periodo:', error)
    return null
  }
}

const toTotals = (row: PeriodRow | null): PulsoTotals | null => row && {
  ventas: Number(row.ventas), tickets: Number(row.pedidos), comensales: Number(row.comensales),
}

/**
 * El último día con ventas hasta hoy; null si no hay, undefined si no se pudo saber. `hasta` no
 * pasa de hoy: si hoy no se vendió y aun así dice hoy, hay ventas con fecha futura y se busca aparte.
 */
async function readLastDay(locationId: string, today: string): Promise<string | null | undefined> {
  const row = await readPeriod(locationId, { from: today, to: today })
  if (!row) return undefined
  const hasta = row.hasta?.slice(0, 10) ?? null
  if (hasta !== today || Number(row.pedidos) > 0) return hasta
  try {
    const { data, error } = await getSupabase().rpc('get_daily_sales_full', { p_location_id: locationId })
      .lte('fecha', today).order('fecha', { ascending: false }).limit(1)
    if (error) logger.warn('[usePulso] get_daily_sales_full:', error.message)
    return error ? undefined : (data as { fecha: string }[])[0]?.fecha.slice(0, 10) ?? null
  } catch (error) {
    logger.warn('[usePulso] get_daily_sales_full:', error)
    return undefined
  }
}

async function loadPulso(locationId: string, history: History): Promise<Loaded | null> {
  const today = todayInArgentina()
  const last = await readLastDay(locationId, today)
  if (last === undefined) return null
  const ranges = pulsoRanges(last ?? today)
  const [current, previous] = await Promise.all([
    Promise.all(PERIODS.map(p => readPeriod(locationId, ranges[p]))),
    Promise.all(PERIODS.map(p => { const range = ranges[p].previous; return range ? readPeriod(locationId, range) : null })),
  ])
  const byPeriod = (rows: (PeriodRow | null)[]) =>
    Object.fromEntries(PERIODS.map((p, i) => [p, toTotals(rows[i])])) as Record<PulsoPeriod, PulsoTotals | null>
  const firstDay = history.dailyFull[0]?.fecha.slice(0, 10), months = history.ventasMensuales.map(v => v.mes)
  const canCompare = Object.fromEntries(PERIODS.map(p => [p, hasFullPrevious(p, ranges[p], firstDay, months)])) as Record<PulsoPeriod, boolean>
  return { locationId, last, ranges, current: byPeriod(current), previous: byPeriod(previous), canCompare }
}

/** Los números de El Pulso. Espera al tablero, que renueva la sesión si venció. */
export function usePulso(locationId: string, period: PulsoPeriod): PulsoView {
  const { data, error, isLoading } = useDashboardDataCtx()
  const [result, setResult] = useState<{ locationId: string; loaded: Loaded | null } | null>(null)

  useEffect(() => {
    if (!locationId || !data || isLoading) return
    let cancelled = false
    void loadPulso(locationId, data).then(loaded => { if (!cancelled) setResult({ locationId, loaded }) })
    return () => { cancelled = true }
  }, [locationId, data, isLoading])

  const empty = { last: null, range: null, totals: null, changes: null }
  if (!data && error) return { status: 'failed', ...empty }
  if (!data || isLoading || result?.locationId !== locationId) return { status: 'loading', ...empty }
  const loaded = result.loaded
  if (!loaded) return { status: 'failed', ...empty }

  const range = loaded.ranges[period]
  const totals = loaded.current[period]
  if (!totals) return { status: 'failed', ...empty, last: loaded.last, range }
  return { status: 'ok', last: loaded.last, range, totals, changes: pulsoChanges(totals, loaded.canCompare[period] ? loaded.previous[period] : null) }
}
