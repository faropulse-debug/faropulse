import { useEffect, useState } from 'react'
import { toBusinessConfigLookup, type BusinessConfigLookup, type BusinessConfigRow } from '@/lib/business-config'
import { logger } from '@/lib/logger'
import { getSupabase } from '@/lib/supabase'

export type ConfigLoadStatus = 'loading' | 'ready' | 'error'

const EMPTY: BusinessConfigLookup = {}

/** La configuración de un local. Una clave ausente no está configurada: nunca se completa con otro valor. */
export function useBusinessConfig(locationId: string | null): { config: BusinessConfigLookup; status: ConfigLoadStatus } {
  const [state, setState] = useState<{ locationId: string | null; config: BusinessConfigLookup; status: ConfigLoadStatus }>({ locationId, config: EMPTY, status: 'loading' })

  useEffect(() => {
    if (!locationId) return
    let cancelled = false
    const fail = (message: string) => {
      if (cancelled) return
      logger.error('[useBusinessConfig] get_location_business_config failed:', message)
      setState({ locationId, config: EMPTY, status: 'error' })
    }
    async function load() {
      const { data, error } = await getSupabase().rpc('get_location_business_config', { p_location_id: locationId })
      if (error) { fail(error.message); return }
      if (!cancelled) setState({ locationId, config: toBusinessConfigLookup((data ?? []) as BusinessConfigRow[]), status: 'ready' })
    }
    load().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)))
    return () => { cancelled = true }
  }, [locationId])

  // Lo que se cargó para otro local no vale para este.
  return state.locationId === locationId ? state : { config: EMPTY, status: 'loading' }
}
