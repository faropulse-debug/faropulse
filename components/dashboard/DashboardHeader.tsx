'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { logger } from '@/lib/logger'

const ACTION = 'cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition-colors hover:border-white/25 hover:text-white'

/** Qué local se está mirando, y cómo pasar a otro o salir. */
export function DashboardHeader() {
  const router = useRouter()
  const { user, signOut } = useAuth()
  const active  = user?.activeMembership
  const orgName = active?.organization?.name
  const title   = active?.location?.name ?? orgName ?? 'Dashboard'

  async function handleSignOut() {
    // signOut() limpia la sesión de la app aunque falle la red: se sale igual.
    await signOut().catch(err => logger.warn('[DashboardHeader] signOut:', err))
    router.push('/login')
  }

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
        <button type="button" onClick={handleSignOut} className={ACTION}>Cerrar sesión</button>
      </div>
    </header>
  )
}
