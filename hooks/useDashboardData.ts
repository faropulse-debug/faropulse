'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { getSupabase } from '@/lib/supabase'
import { firstNumberTimer, getUsageUser, trackSessionError } from '@/lib/usage'
import { logger } from '@/lib/logger'
import { readAllPnl } from '@/lib/pnl/leer'
import { type VentaCanal }      from '@/src/lib/canal-helpers'
import { type VentaFamilia }    from '@/src/lib/familia-helpers'
import { type VentaDiaSemana }  from '@/src/lib/dia-semana-helpers'
import { type VentaFranja }    from '@/src/lib/franja-helpers'
import { type RawComensalRow }  from '@/src/components/charts/ComensalesChart'
import { type RawTicketRow }    from '@/src/components/charts/TicketPromedioChart'
import { type WeeklySaleRow }   from '@/src/components/charts/PESemanalChart'
import { type DailySaleRow }    from '@/src/components/charts/PEDiarioChart'

export type { VentaCanal, VentaFamilia, VentaDiaSemana, VentaFranja, RawComensalRow, RawTicketRow, WeeklySaleRow, DailySaleRow }

export interface VentaDiaria {
  fecha:      string
  ventas:     number
  tickets:    number
  comensales: number
}

export interface VentaSemanal {
  semana:     string
  ventas:     number
  tickets:    number
  comensales: number
}

export interface VentaMensual {
  mes:        string
  ventas:     number
  tickets:    number
  comensales: number
}

export interface FinancialResult {
  periodo:   string
  categoria: string
  concepto:  string
  monto:     number
}

export interface DashboardData {
  ventasDiarias:      VentaDiaria[]
  ventasSemanales:    VentaSemanal[]
  ventasMensuales:    VentaMensual[]
  financialResults:   FinancialResult[]
  /** No se pudo leer el P&L: que la lista venga vacía no quiere decir que falte cargarlo. */
  financialResultsFailed: boolean
  /** Lo mismo para las ventas: una lista vacía por error no es "vendiste $0". */
  ventasFailed: { diarias: boolean; semanales: boolean; mensuales: boolean }
  ventasPorCanal:     VentaCanal[]
  ventasPorFamilia:   VentaFamilia[]
  ventasPorDiaSemana: VentaDiaSemana[]
  ventasPorFranja:    VentaFranja[]
  comensalesFull:     RawComensalRow[]
  ticketPromedioFull: RawTicketRow[]
  weeklyFull:         WeeklySaleRow[]
  dailyFull:          DailySaleRow[]
}

interface UseDashboardDataReturn {
  data:          DashboardData | null
  isLoading:     boolean
  isRefreshing:  boolean
  error:         string | null
  lastUpdated:   Date | null
  refetch:       () => void
}

// Extracts an array from a settled RPC result; logs a warning on any failure
// so the rest of the dashboard keeps rendering with the data that did load.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function safeArr<T = any>(result: PromiseSettledResult<any>, name: string): T[] {
  if (result.status === 'rejected') {
    logger.warn(`[useDashboardData] ${name} rejected:`, result.reason)
    return []
  }
  if (result.value?.error) {
    logger.warn(`[useDashboardData] ${name} error:`, result.value.error.message)
    return []
  }
  return (result.value?.data ?? []) as T[]
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const failed = (result: PromiseSettledResult<any>) => result.status === 'rejected' || Boolean(result.value?.error)

// Detects PGRST301 (JWT expired) / HTTP 401 from a settled RPC result.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isAuthError(result: PromiseSettledResult<any>): boolean {
  if (result.status !== 'fulfilled') return false
  const err = result.value?.error
  if (!err) return false
  return (
    err.code === 'PGRST301' ||
    err.status === 401 ||
    result.value.status === 401 ||
    /jwt|expired|unauthorized/i.test(String(err.message ?? ''))
  )
}

// Runs all 12 RPCs concurrently — extracted so the load() function can retry on auth error.
function runAllRPCs(locationId: string, onFirstNumber: () => void) {
  return Promise.allSettled([
    getSupabase().rpc('get_ventas_semana',         { p_location_id: locationId }),
    getSupabase().rpc('get_ventas_semanales',      { p_location_id: locationId }),
    // Las ventas son la base del tablero: cuando llegan se ve el primer número.
    getSupabase().rpc('get_ventas_mensuales',      { p_location_id: locationId }).then((res: { error: unknown; data: unknown[] | null }) => {
      if (!res.error && res.data?.length) onFirstNumber()
      return res
    }),
    readAllPnl((from, to) => getSupabase().rpc('get_financial_results', { p_location_id: locationId })
      .order('periodo').order('categoria').order('concepto').range(from, to)),
    getSupabase().rpc('get_ventas_por_canal',      { p_location_id: locationId }),
    getSupabase().rpc('get_ventas_por_familia',    { p_location_id: locationId }),
    getSupabase().rpc('get_ventas_por_dia_semana', { p_location_id: locationId }),
    getSupabase().rpc('get_ventas_por_franja',     { p_location_id: locationId }),
    getSupabase().rpc('get_comensales_full',       { p_location_id: locationId }),
    getSupabase().rpc('get_ticket_promedio_full',  { p_location_id: locationId }),
    getSupabase().rpc('get_weekly_sales_full',     { p_location_id: locationId }),
    getSupabase().rpc('get_daily_sales_full',      { p_location_id: locationId }),
  ])
}

export function useDashboardData(locationId: string): UseDashboardDataReturn {
  const [data,          setData]          = useState<DashboardData | null>(null)
  const [isLoading,     setIsLoading]     = useState(true)
  const [isRefreshing,  setIsRefreshing]  = useState(false)
  const [error,         setError]         = useState<string | null>(null)
  const [lastUpdated,   setLastUpdated]   = useState<Date | null>(null)
  // Tracks which locationId produced the current `data` so we can distinguish
  // a first-load (no data yet) from a background refresh (stale data available).
  const loadedForRef = useRef<string | null>(null)

  const load = useCallback(async () => {
    logger.debug('[useDashboardData] locationId:', locationId)
    if (!locationId) {
      logger.debug('[useDashboardData] locationId vacío — esperando useAuth')
      setIsLoading(false)
      return
    }
    if (loadedForRef.current === locationId) {
      setIsRefreshing(true)
    } else {
      setIsLoading(true)
    }
    setError(null)
    // Se toman al empezar: durante la espera o el reintento puede haber entrado otra persona.
    const user = getUsageUser()
    const onFirstNumber = firstNumberTimer(locationId)

    try {
      // allSettled: each RPC resolves independently — one failure never kills the rest.
      let results = await runAllRPCs(locationId, onFirstNumber)
      let sessionLost = false

      // Auto-recovery: if any RPC returned an auth error (JWT expired / 401),
      // call refreshSession() to force a new JWT from @supabase/ssr,
      // then retry once. If the retry also fails, safeArr logs warnings and returns [].
      if (results.some(isAuthError)) {
        logger.warn('[useDashboardData] auth error detectado — refresh de sesión + reintento')
        const { error: refreshError } = await getSupabase().auth.refreshSession()
        results = await runAllRPCs(locationId, onFirstNumber)
        // Sin renovar la sesión, el reintento puede volver vacío en vez de con error.
        const isEmpty = results.every(r => r.status === 'rejected' || !r.value?.data?.length)
        if (results.some(isAuthError) || (refreshError && isEmpty)) {
          logger.warn('[useDashboardData] reintento también falló — dejando estado vacío')
          sessionLost = true
          trackSessionError('sesion', user, locationId)
          setError('Se cortó la sesión. Recargá la página para volver a entrar.')
        }
      }

      setData({
        ventasDiarias:      safeArr<VentaDiaria>     (results[0], 'get_ventas_semana'),
        ventasSemanales:    safeArr<VentaSemanal>    (results[1], 'get_ventas_semanales'),
        ventasMensuales:    safeArr<VentaMensual>    (results[2], 'get_ventas_mensuales'),
        financialResults:   safeArr<FinancialResult> (results[3], 'get_financial_results'),
        financialResultsFailed: failed(results[3]),
        ventasFailed: {
          diarias:   sessionLost || failed(results[0]),
          semanales: sessionLost || failed(results[1]),
          mensuales: sessionLost || failed(results[2]),
        },
        ventasPorCanal:     safeArr<VentaCanal>      (results[4], 'get_ventas_por_canal'),
        ventasPorFamilia:   safeArr<VentaFamilia>    (results[5], 'get_ventas_por_familia'),
        ventasPorDiaSemana: safeArr<VentaDiaSemana>  (results[6], 'get_ventas_por_dia_semana'),
        ventasPorFranja:    safeArr<VentaFranja>     (results[7], 'get_ventas_por_franja'),
        comensalesFull:     safeArr<RawComensalRow>  (results[8],  'get_comensales_full'),
        ticketPromedioFull: safeArr<RawTicketRow>    (results[9],  'get_ticket_promedio_full'),
        weeklyFull:         safeArr<WeeklySaleRow>   (results[10], 'get_weekly_sales_full'),
        dailyFull:          safeArr<DailySaleRow>    (results[11], 'get_daily_sales_full'),
      })
      loadedForRef.current = locationId
      setLastUpdated(new Date())
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error desconocido'
      logger.error('[useDashboardData] unexpected error:', msg)
      setError(msg)
    } finally {
      setIsLoading(false)
      setIsRefreshing(false)
    }
  }, [locationId])

  // Initial load (and re-load when locationId changes)
  useEffect(() => { load() }, [load])

  // Re-fetch when the user returns to the tab — catches sessions that expired
  // while the tab was in the background and weren't caught by TOKEN_REFRESHED.
  useEffect(() => {
    if (!locationId) return
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [load, locationId])

  return { data, isLoading, isRefreshing, error, lastUpdated, refetch: load }
}
