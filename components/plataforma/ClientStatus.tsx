'use client'

import { useEffect, useState } from 'react'
import { AddOwner, LocationOwners, type OwnerRow } from '@/components/plataforma/ClientOwners'
import { InvitationLink, type Link } from '@/components/plataforma/InvitationLink'
import { NewClient } from '@/components/plataforma/NewClient'
import { PendingOwner, type PendingOwnerRow } from '@/components/plataforma/PendingOwner'
import { Loading, LoadError } from '@/components/plataforma/ui'
import type { PlatformClient } from '@/lib/platform-client'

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
export function ClientStatus({ db }: { db: PlatformClient }) {
  const [rows, setRows] = useState<ClientRow[] | 'cargando' | 'error'>('cargando')
  const [pending, setPending] = useState<PendingOwnerRow[]>([])
  const [owners, setOwners] = useState<OwnerRow[]>([])
  /** Un solo enlace en pantalla, el último: al generar otro, el anterior pudo dejar de servir. */
  const [link, setLink] = useState<Link | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [status, waiting, current] = await Promise.all([
          db.rpc('platform_client_status'), db.rpc('platform_pending_owners'), db.rpc('platform_owners'),
        ])
        if (cancelled) return
        if (status.error || waiting.error || current.error || !status.data) { setRows('error'); return }
        setPending(waiting.data as PendingOwnerRow[])
        setOwners(current.data as OwnerRow[])
        setRows(status.data as ClientRow[])
      } catch {
        if (!cancelled) setRows('error')
      }
    }
    void load()
    return () => { cancelled = true }
  }, [attempt, db])

  const reload = () => setAttempt(n => n + 1)
  if (rows === 'cargando') return <Loading>Cargando clientes...</Loading>
  if (rows === 'error') {
    return <LoadError onRetry={() => { setRows('cargando'); setAttempt(n => n + 1) }}>No se pudo cargar el estado de los clientes.</LoadError>
  }

  const byClient = new Map<string, ClientRow[]>()
  for (const row of rows) byClient.set(row.org_id, [...(byClient.get(row.org_id) ?? []), row])
  const clients = [...byClient.values()]
  return (
    <section className="mx-auto max-w-5xl" aria-labelledby="clientes">
      <h2 id="clientes" className="mb-4 text-lg font-medium">Clientes</h2>
      {link && <div className="mb-4"><InvitationLink key={link.token} {...link} /></div>}
      <NewClient db={db} onLink={setLink} onChanged={reload} />
      {clients.length === 0 && <p className="text-gray-400">Todavía no hay clientes.</p>}
      <ul className="space-y-4">
        {clients.map(client => (
          <li key={client[0].org_id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <h3 className="mb-3 font-medium">{client[0].cliente}</h3>
            {pending.filter(p => p.org_id === client[0].org_id).map(p => <PendingOwner key={p.invitation_id + p.vence} db={db} row={p} onLink={setLink} onChanged={reload} />)}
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
                    <LocationOwners db={db} place={row.local ?? ''} owners={owners.filter(o => o.location_id === row.location_id)} onChanged={reload} />
                  </li>
                ))}
              </ul>
            )}
            {client[0].location_id !== null && <AddOwner db={db} orgId={client[0].org_id} places={client.map(r => ({ id: r.location_id!, name: r.local ?? '' }))} onLink={setLink} onChanged={reload} />}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-gray-400">{label}</dt><dd>{value}</dd></div>
}
