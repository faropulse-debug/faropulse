'use client'

import { useCallback, useEffect, useState } from 'react'
import NextLink from 'next/link'
import { InviteForm } from '@/components/equipo/InviteForm'
import { PendingInvitation } from '@/components/equipo/PendingInvitation'
import { InvitationLink, type Link } from '@/components/plataforma/InvitationLink'
import { Loading, LoadError } from '@/components/plataforma/ui'
import { useAuth } from '@/hooks/useAuth'
import { ROLE_LABELS } from '@/lib/role-labels'
import { getSupabase } from '@/lib/supabase'
import type { Access, TeamOverview } from '@/lib/team'

/** SF-2 · Quién entra a los locales de los que esta persona es dueña. La base decide qué ve y qué puede. */
export default function EquipoPage() {
  const { locationId, isLoading, retry } = useAuth()
  return (
    <main className="min-h-[100dvh] px-4 py-8 sm:px-8" style={{ background: 'var(--color-bg-primary)' }}>
      <div className="mx-auto max-w-3xl">
        <NextLink href="/role-select" className="inline-flex min-h-11 items-center text-sm text-gray-300 hover:text-white">← Volver</NextLink>
        <h1 className="mb-6 mt-2 text-xl font-semibold" style={{ fontFamily: 'var(--font-display)' }}>Equipo</h1>
        {locationId ? <Team key={locationId} locationId={locationId} />
          : isLoading ? <Loading /> : <LoadError onRetry={retry}>No pudimos confirmar tu sesión.</LoadError>}
      </div>
    </main>
  )
}

function Team({ locationId }: { locationId: string }) {
  const [team, setTeam] = useState<TeamOverview | 'cargando' | 'error'>('cargando')
  /** Un solo enlace en pantalla, el último. */
  const [link, setLink] = useState<Link | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const { data, error } = await getSupabase().rpc('team_overview', { p_location_id: locationId })
        if (!cancelled) setTeam(error || !data ? 'error' : data as TeamOverview)
      } catch {
        if (!cancelled) setTeam('error')
      }
    }
    void load()
    return () => { cancelled = true }
  }, [locationId, attempt])
  const reload = useCallback(() => setAttempt(n => n + 1), [])

  // El enlace recién creado queda a la vista aunque falle actualizar la lista: no se vuelve a mostrar.
  const shown = link && <div className="mb-6"><InvitationLink key={link.token} {...link} /></div>
  if (team === 'cargando') return <Loading>Cargando tu equipo...</Loading>
  if (team === 'error') return <>{shown}<LoadError onRetry={() => { setTeam('cargando'); reload() }}>No se pudo cargar tu equipo.</LoadError></>

  const names = new Map(team.locales.map(l => [l.id, l.nombre]))
  const describe = (access: Access[]) => access
    .map(a => `${names.get(a.local)}: ${ROLE_LABELS[a.rol]}`).sort((a, b) => a.localeCompare(b, 'es')).join(' · ')
  return (
    <>
      <p className="mb-6 text-gray-300">{team.cliente}</p>
      {shown}
      <InviteForm locales={team.locales} onLink={setLink} onChanged={reload} />
      {team.pendientes.length > 0 && (
        <section aria-labelledby="pendientes" className="mt-8">
          <h2 id="pendientes" className="mb-3 text-lg font-medium">Invitaciones pendientes</h2>
          <ul className="space-y-3">
            {team.pendientes.map(p => <PendingInvitation key={p.id} row={p} access={describe(p.accesos)} onLink={setLink} onChanged={reload} />)}
          </ul>
        </section>
      )}
      <section aria-labelledby="personas" className="mt-8">
        <h2 id="personas" className="mb-3 text-lg font-medium">Personas con acceso</h2>
        <ul className="space-y-3">
          {team.personas.map(p => (
            <li key={p.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm">
              <p className="font-medium">{p.nombre} {p.nombre !== p.correo && <span className="font-normal text-gray-400 wrap-anywhere">{p.correo}</span>}</p>
              <p className="mt-1 text-gray-300">{describe(p.accesos)}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
