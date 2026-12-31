'use client'

import { useCallback, useEffect, useState } from 'react'
import NextLink from 'next/link'
import { ChangeLog } from '@/components/equipo/ChangeLog'
import { InviteForm } from '@/components/equipo/InviteForm'
import { PendingInvitation } from '@/components/equipo/PendingInvitation'
import { PersonAccess } from '@/components/equipo/PersonAccess'
import { InvitationLink, type Link } from '@/components/plataforma/InvitationLink'
import { Loading, LoadError } from '@/components/plataforma/ui'
import { useAuth } from '@/hooks/useAuth'
import { ROLE_LABELS } from '@/lib/role-labels'
import { getSupabase } from '@/lib/supabase'
import type { Access, TeamChange, TeamOverview } from '@/lib/team'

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
  const [changes, setChanges] = useState<TeamChange[] | null>([])
  /** Un solo enlace en pantalla, el último. */
  const [link, setLink] = useState<Link | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const db = getSupabase(), args = { p_location_id: locationId }
        const [people, log] = await Promise.all([db.rpc('team_overview', args), db.rpc('team_changes', args)])
        if (cancelled) return
        setChanges(log.error ? null : log.data as TeamChange[])
        setTeam(people.error || !people.data ? 'error' : people.data as TeamOverview)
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
              <ul>
                {[...p.accesos].sort((a, b) => (names.get(a.local) ?? '').localeCompare(names.get(b.local) ?? '', 'es')).map(a => (
                  <PersonAccess key={a.local} userId={p.id} person={p.nombre} place={names.get(a.local) ?? ''} access={a} onChanged={reload} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-gray-400">Para sumar o quitar a otro dueño, escribile a FaroPulse.</p>
      </section>
      <ChangeLog changes={changes} />
    </>
  )
}
