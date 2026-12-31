'use client'

import { useEffect, useState } from 'react'
import { getSupabase } from '@/lib/supabase'

/** Una fila de platform_client_status(): un local, o un cliente que todavía no tiene. */
export interface ClientRow {
  org_id: string
  cliente: string
  location_id: string | null
  local: string | null
  usuarios_activos: number
  ultimo_uso: string | null
  ultima_carga: string | null
  configurado: boolean
  sin_acceso_7d: number
  errores_sesion_7d: number
}

const day = (value: string | null) => value
  ? new Date(value).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' })
  : 'Nunca'

/** Estado de cada cliente, sin sus números. La base lo entrega solo con la doble verificación. */
export function ClientStatus() {
  const [rows, setRows] = useState<ClientRow[] | 'cargando' | 'error'>('cargando')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const { data, error } = await getSupabase().rpc('platform_client_status')
        if (!cancelled) setRows(error || !data ? 'error' : data as ClientRow[])
      } catch {
        if (!cancelled) setRows('error')
      }
    }
    void load()
    return () => { cancelled = true }
  }, [attempt])

  if (rows === 'cargando') return <p role="status" className="text-center text-gray-400">Cargando clientes...</p>
  if (rows === 'error') {
    return (
      <div role="alert" className="text-center">
        <p className="mb-4 text-gray-200">No se pudo cargar el estado de los clientes.</p>
        <button type="button" onClick={() => { setRows('cargando'); setAttempt(n => n + 1) }} className="min-h-11 rounded-lg bg-amber-500 px-5 font-medium text-gray-950 hover:bg-amber-400">Reintentar</button>
      </div>
    )
  }

  const byClient = new Map<string, ClientRow[]>()
  for (const row of rows) byClient.set(row.org_id, [...(byClient.get(row.org_id) ?? []), row])
  const clients = [...byClient.values()]
  return (
    <section className="mx-auto max-w-5xl" aria-labelledby="clientes">
      <h2 id="clientes" className="mb-4 text-lg font-medium">Clientes</h2>
      {clients.length === 0 && <p className="text-gray-400">Todavía no hay clientes.</p>}
      <ul className="space-y-4">
        {clients.map(client => (
          <li key={client[0].org_id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <h3 className="mb-3 font-medium">{client[0].cliente}</h3>
            {client[0].location_id === null ? <p className="text-sm text-gray-400">Sin locales.</p> : (
              <ul className="space-y-4">
                {client.map(row => (
                  <li key={row.location_id} className="border-t border-white/10 pt-3">
                    <p className="mb-2 text-sm font-medium text-amber-400">{row.local}</p>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-5">
                      <Fact label="Usuarios activos" value={String(row.usuarios_activos)} />
                      <Fact label="Último uso" value={day(row.ultimo_uso)} />
                      <Fact label="Última carga" value={day(row.ultima_carga)} />
                      <Fact label="Configurado" value={row.configurado ? 'Sí' : 'No'} />
                      <Fact label="Problemas de ingreso, 7 días" value={String(Number(row.sin_acceso_7d) + Number(row.errores_sesion_7d))} />
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-gray-400">{label}</dt><dd>{value}</dd></div>
}
