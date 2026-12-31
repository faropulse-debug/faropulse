'use client'

import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'

const ACTION = 'cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition-colors hover:border-white/25 hover:text-white'

/** Qué local se está mirando, y cómo pasar a otro o salir. */
export function DashboardHeader() {
  const { user, signOut } = useAuth()
  const active  = user?.activeMembership
  const orgName = active?.organization?.name
  const title   = active?.location?.name ?? orgName ?? 'Dashboard'

  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {orgName && orgName !== title && (
          <p className="m-0 text-[0.65rem] tracking-[0.14em] text-white/40 uppercase" style={{ overflowWrap: 'anywhere' }}>{orgName}</p>
        )}
        <h1 className="m-0 text-xl font-bold text-white/90" style={{ fontFamily: "'Syne', sans-serif", overflowWrap: 'anywhere' }}>{title}</h1>
      </div>
      <div className="flex gap-2">
        {/* Con un solo local no hay otro al que cambiar. */}
        {(user?.memberships.length ?? 0) > 1 && <Link href="/role-select" className={ACTION}>Cambiar local</Link>}
        <button type="button" onClick={() => signOut()} className={ACTION}>Cerrar sesión</button>
      </div>
    </header>
  )
}
