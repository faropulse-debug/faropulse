'use client'

import { useMemo }              from 'react'
import { useBusinessConfig }    from '@/hooks/useBusinessConfig'
import { readAssumptions }      from '@/lib/projection'
import { useDashboardDataCtx }  from '@/providers/DashboardDataProvider'
import { SectionLabel }         from '@/components/dashboard/SectionLabel'
import ProyeccionEjecutivaChart from '../../charts/ProyeccionEjecutivaChart'

interface Props {
  locationId: string
}

export function ProyeccionSection({ locationId }: Props) {
  const { data, isLoading, isRefreshing } = useDashboardDataCtx()
  const { config, status } = useBusinessConfig(locationId)
  const result = useMemo(() => readAssumptions(config), [config])

  return (
    <div style={{ marginBottom: '52px' }}>
      <SectionLabel>Proyección Ejecutiva</SectionLabel>
      <div style={{ opacity: isRefreshing ? 0.6 : 1, transition: 'opacity 0.3s' }}>
        {isLoading || status === 'loading' ? (
          <div className="animate-pulse rounded-2xl bg-white/5 h-[600px]" />
        ) : status === 'error' || 'missing' in result ? (
          <div role="status" className="rounded-2xl bg-white/5 border border-white/10 p-8 text-center text-white/70">
            {status === 'error' || !('missing' in result) ? 'No se pudo cargar la configuración de este local. Recargá la página para reintentar.' : (
              <>
                <p className="mb-3">Todavía no podemos proyectar este local. Falta cargar:</p>
                <ul className="mb-3 text-sm text-white/60">{result.missing.map(label => <li key={label}>{label}</li>)}</ul>
                <p className="text-sm text-white/60">Escribile a FaroPulse para completarlo.</p>
              </>
            )}
          </div>
        ) : (
          <ProyeccionEjecutivaChart
            data={data?.financialResults ?? []}
            comensalesData={data?.comensalesFull ?? []}
            assumptions={result.assumptions}
          />
        )}
      </div>
    </div>
  )
}
