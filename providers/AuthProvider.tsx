'use client'

import { createContext, useContext, useState, useEffect, useRef } from 'react'
import * as Sentry from '@sentry/nextjs'
import { closeSession } from '@/lib/session'
import { isClosedSession, readCookies } from '@/lib/closed-session'
import { usePathname } from 'next/navigation'
import { getSupabase } from '@/lib/supabase'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { logger } from '@/lib/logger'
import { getUsageUser, setUsageUser, trackSessionError } from '@/lib/usage'
import type { AuthUser, Membership, Role } from '@/types/auth'

const STORAGE_KEY    = 'faro_active_membership'
/** One key per user, so people sharing a browser don't see each other's location. */
const LAST_LOCATION_KEY = 'faro_last_location'
const LOCATION_ERROR = 'No pudimos cargar tu local. Recargá la página.'
const LOAD_ERROR     = 'No pudimos cargar tus locales. Revisá tu conexión y probá de nuevo.'
const SESSION_ERROR  = 'No pudimos confirmar tu sesión. Probá de nuevo o volvé a ingresar.'

/** Cómo figura cada error en el registro de uso. */
const ERROR_DETAIL: Record<string, string> = {
  [SESSION_ERROR]:  'sesion',
  [LOAD_ERROR]:     'locales',
  [LOCATION_ERROR]: 'local_sin_configurar',
}

/** Longest a visitor waits on 'loading' / 'resolving' before it becomes 'error'. */
const RESOLVE_TIMEOUT_MS = 8_000

const DEV_FALLBACK_LOCATION_ID = 'bbbbbbbb-0000-0000-0000-000000000001'
const DEV_FALLBACK_ORG_ID      = 'aaaaaaaa-0000-0000-0000-000000000001'

// ── Active-location cookies ──────────────────────────────────────────────────
//
// proxy.ts reads faro_location to know which membership applies. The cookies are
// a mirror of the active membership; the source stays STORAGE_KEY (localStorage),
// resolved in buildUser().

function writeActiveCookies(membership: Membership) {
  document.cookie = `faro_role=${membership.role}; path=/; max-age=86400; SameSite=Lax`
  document.cookie = membership.location_id
    ? `faro_location=${membership.location_id}; path=/; max-age=86400; SameSite=Lax`
    : 'faro_location=; path=/; max-age=0; SameSite=Lax'
}

function clearActiveCookies() {
  document.cookie = 'faro_role=; path=/; max-age=0; SameSite=Lax'
  document.cookie = 'faro_location=; path=/; max-age=0; SameSite=Lax'
}

function readLocationCookie(): string | null {
  return document.cookie.match(/(?:^|;\s*)faro_location=([^;]+)/)?.[1] ?? null
}

/**
 * Realigns the cookies when they name a different location than the membership
 * on screen (e.g. localStorage was cleared, or another user signed in on this
 * browser). A missing cookie stays missing: the user has to pick a location.
 *
 * Returns true if the current page was let through for the other location and
 * has to be requested again.
 */
export function syncActiveCookies(active: Membership | null): boolean {
  if (!active?.location_id) return false
  const cookieLocation = readLocationCookie()
  if (!cookieLocation || cookieLocation === active.location_id) return false

  writeActiveCookies(active)
  // Re-read before asking for a reload, so an unwritable cookie can't loop.
  return readLocationCookie() === active.location_id
    && window.location.pathname.startsWith('/dashboard/')
}

function readLastMembership(userId: string, memberships: Membership[]): Membership | null {
  const locationId = localStorage.getItem(`${LAST_LOCATION_KEY}:${userId}`)
  return (locationId && memberships.find(m => m.location_id === locationId)) || null
}

// The query returns no particular order. The id breaks ties between equal names.
function byLocationName(a: Membership, b: Membership): number {
  return (a.location?.name ?? '').localeCompare(b.location?.name ?? '', 'es') || a.id.localeCompare(b.id)
}

// Pure async builder — cancellable via the `cancelled` ref in the effect.
// Throws if any query fails: a failed query says nothing about the user's access,
// so it must never be read as "no memberships".
async function buildUser(session: Session): Promise<{ user: AuthUser; error: string | null }> {
  const supabase = getSupabase()

  const [profileResult, membershipsResult] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, full_name')
      .eq('id', session.user.id)
      .single(),
    supabase
      .from('memberships')
      .select('*, organization:organizations(id, name, slug, plan), location:locations(id, name)')
      .eq('user_id', session.user.id)
      .eq('is_active', true),
  ])

  if (profileResult.error || !profileResult.data) {
    throw new Error(`profile query failed: ${profileResult.error?.message ?? 'no data'}`)
  }
  if (membershipsResult.error || !membershipsResult.data) {
    throw new Error(`memberships query failed: ${membershipsResult.error?.message ?? 'no data'}`)
  }

  const memberships = (membershipsResult.data as Membership[]).sort(byLocationName)
  const lastMembership = readLastMembership(session.user.id, memberships)

  const storedId = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
  const activeMembership =
    (storedId ? memberships.find(m => m.id === storedId && m.location_id) : null)
    ?? memberships.find(m => m.location_id)
    ?? null

  if (memberships.length > 0 && !activeMembership) {
    logger.error('[AuthProvider] memberships exist but none resolved a location_id')
    return {
      user: {
        profile: { ...profileResult.data, email: session.user.email ?? '' },
        memberships,
        activeMembership: null,
        lastMembership,
      },
      error: LOCATION_ERROR,
    }
  }

  return {
    user: {
      profile: { ...profileResult.data, email: session.user.email ?? '' },
      memberships,
      activeMembership,
      lastMembership,
    },
    error: null,
  }
}

// ── Context ──────────────────────────────────────────────────────────────────

/**
 * loading    — reading the user's profile and memberships (or nothing received yet)
 * resolving  — the browser has no session yet; it may still arrive as SIGNED_IN
 * ready      — `user` is loaded and its memberships are the DB's answer
 * error      — a query failed or timed out; `error` says what, `retry()` tries again
 * signed_out — the session ended
 */
export type AuthStatus = 'loading' | 'resolving' | 'ready' | 'error' | 'signed_out'

export interface AuthContextValue {
  user:                AuthUser | null
  status:              AuthStatus
  /** status is 'loading' or 'resolving' */
  isLoading:           boolean
  error:               string | null
  role:                Role | null
  isOwner:             boolean
  isManager:           boolean
  /** Resolved location_id of the active membership. Includes DEV fallback in development. */
  locationId:          string | null
  /** Resolved org_id of the active membership. Includes DEV fallback in development. */
  orgId:               string | null
  setActiveMembership: (membershipId: string) => void
  signOut:             () => Promise<void>
  /** Reads the session and the memberships again. Meant for status 'error'. */
  retry:               () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

// ── Provider ─────────────────────────────────────────────────────────────────
//
// Mount this ONCE at the root — it owns the single onAuthStateChange subscription
// and persists across client-side navigations, giving every page a stable shared
// auth state with zero redundant buildUser calls.
//
// Guarantees:
//   • 'ready' only after both queries succeeded, so "ready with 0 memberships" is
//     the only state that means "no access"
//   • 'loading' and 'resolving' last at most RESOLVE_TIMEOUT_MS each, then 'error'.
//     A late answer still lands, unless a retry or a newer answer came first
//   • Null session on any event other than SIGNED_OUT / INITIAL_SESSION is treated as
//     transient and never clears a valid user already in state
//   • With a user loaded, later events refresh in the background: a failure there
//     never changes status nor clears the user
//   • TOKEN_REFRESHED with a valid user already loaded skips buildUser
//   • setUser never degrades: if prev has activeMembership and built does not, prev is kept
//     (with a Sentry warning so we can investigate the underlying cause)
//
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user,   setUser]   = useState<AuthUser | null>(null)
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [error,  setError]  = useState<string | null>(null)
  const userRef  = useRef<AuthUser | null>(null)
  const retryRef = useRef<() => void>(() => {})
  /** De quién es la sesión que cargó esta pestaña. */
  const sessionUserRef = useRef<string | null>(null)

  useEffect(() => {
    let cancelled = false
    let lastCallId = 0      // newest buildUser call
    let settledId = 0       // answers from calls older than this one are dropped
    let watchdog: ReturnType<typeof setTimeout> | undefined
    let waitingFor: 'loading' | 'resolving' | null = null

    function stopWaiting() {
      clearTimeout(watchdog)
      waitingFor = null
    }

    function fail(message: string) {
      stopWaiting()
      setError(message)
      setStatus('error')
    }

    // Repeated events (Supabase re-emits SIGNED_IN on tab focus) keep the running
    // deadline: only a new stage or a retry gets a new one.
    function wait(next: 'loading' | 'resolving', timeoutMessage: string) {
      if (waitingFor === next) return
      clearTimeout(watchdog)
      waitingFor = next
      setError(null)
      setStatus(next)
      watchdog = setTimeout(() => {
        logger.warn('[AuthProvider] timed out while', next)
        fail(timeoutMessage)
      }, RESOLVE_TIMEOUT_MS)
    }

    function load(session: Session, event: string) {
      // Captured synchronously before deferring so ordering is preserved
      // across rapid consecutive events.
      const callId = ++lastCallId
      sessionUserRef.current = session.user.id
      setUsageUser(session.user.id)
      if (!userRef.current) wait('loading', LOAD_ERROR)

      queueMicrotask(async () => {
        if (cancelled) return
        let built: AuthUser
        let buildError: string | null
        try {
          ({ user: built, error: buildError } = await buildUser(session))
        } catch (err) {
          logger.error('[AuthProvider]', err instanceof Error ? err.message : err)
          // A newer call decides, and a user already on screen stays there.
          if (cancelled || callId !== lastCallId) return
          settledId = callId
          if (!userRef.current) fail(LOAD_ERROR)
          return
        }
        if (cancelled || callId < settledId) return
        settledId = callId

        if (syncActiveCookies(built.activeMembership)) {
          window.location.reload()
          return
        }
        const prev = userRef.current
        let next = built
        if (prev?.activeMembership && !built.activeMembership) {
          Sentry.captureMessage('[AuthProvider] activeMembership dropped to null after auth event — keeping previous', {
            level: 'warning',
            extra: { event, userId: built.profile.id },
          })
          // The location on screen is kept; the suggestion follows the DB.
          next = { ...prev, lastMembership: built.lastMembership }
        }
        userRef.current = next
        setUser(next)
        stopWaiting()
        setError(buildError)
        setStatus('ready')
      })
    }

    retryRef.current = () => {
      if (userRef.current) return
      const attempt = settledId = ++lastCallId // drops every answer asked before the click
      stopWaiting()
      wait('loading', LOAD_ERROR)
      getSupabase().auth.getSession()
        .then(({ data }: { data: { session: Session | null } }) => {
          if (cancelled || attempt !== lastCallId) return // a newer event took over
          if (data.session) load(data.session, 'RETRY')
          else fail(SESSION_ERROR)
        })
        .catch(() => { if (!cancelled && attempt === lastCallId) fail(SESSION_ERROR) })
    }

    // Covers INITIAL_SESSION never arriving. The initial status is already 'loading'.
    watchdog = setTimeout(() => {
      logger.warn('[AuthProvider] INITIAL_SESSION never received')
      fail(SESSION_ERROR)
    }, RESOLVE_TIMEOUT_MS)

    const { data: { subscription } } = getSupabase().auth.onAuthStateChange(
      // NOT async — must return void synchronously so @supabase/auth-js v2's
      // _notifyAllSubscribers() gets an immediate return and signInWithPassword()
      // resolves without waiting for our DB queries (avoids the blocking deadlock).
      (event: AuthChangeEvent, session: Session | null) => {
        if (cancelled) return
        logger.debug('[AuthProvider]', event, session ? 'session OK' : 'session null')

        // Otra pestaña puede avisar que renovó una sesión que ya se cerró: sigue cerrada.
        if (event === 'SIGNED_OUT' || (session && isClosedSession(readCookies(), session.access_token))) {
          settledId = ++lastCallId // drops any answer still in flight
          stopWaiting()
          userRef.current = null
          setUser(null)
          setError(null)
          setStatus('signed_out')
          return
        }

        if (!session) {
          // INITIAL_SESSION can come empty right before SIGNED_IN: not having a
          // session yet is not the same as not having access.
          if (event === 'INITIAL_SESSION' && !userRef.current) wait('resolving', SESSION_ERROR)
          else logger.warn('[AuthProvider] null session on', event, '— ignoring, preserving user')
          return
        }

        if (event === 'TOKEN_REFRESHED' && userRef.current?.activeMembership) return

        load(session, event)
      }
    )

    return () => {
      cancelled = true
      subscription.unsubscribe()
      clearTimeout(watchdog)
    }
  }, [])

  // El error se registra cuando se ve. /login no lo muestra: si la persona sale de ahí con
  // la carga fallida, lo ve en la pantalla siguiente.
  const isLogin = usePathname() === '/login'
  useEffect(() => {
    if (error && !isLogin) trackSessionError(ERROR_DETAIL[error], sessionUserRef.current ?? getUsageUser())
  }, [error, isLogin])

  // ── Derived values ──────────────────────────────────────────────────────────

  const isLoading = status === 'loading' || status === 'resolving'

  const role: Role | null = user?.activeMembership?.role ?? null
  const isOwner   = role === 'owner'
  const isManager = role === 'manager'

  const isDev    = process.env.NODE_ENV === 'development'
  const locationId = user?.activeMembership?.location_id ?? (isDev ? DEV_FALLBACK_LOCATION_ID : null)
  const orgId      = user?.activeMembership?.org_id      ?? (isDev ? DEV_FALLBACK_ORG_ID      : null)

  // ── Actions ─────────────────────────────────────────────────────────────────

  function setActiveMembership(membershipId: string) {
    if (!user) return
    const membership = user.memberships.find(m => m.id === membershipId)
    if (!membership) return
    localStorage.setItem(STORAGE_KEY, membershipId)
    writeActiveCookies(membership)
    if (membership.location_id) {
      localStorage.setItem(`${LAST_LOCATION_KEY}:${user.profile.id}`, membership.location_id)
    }
    const next = {
      ...user,
      activeMembership: membership,
      lastMembership: membership.location_id ? membership : user.lastMembership,
    }
    userRef.current = next
    setUser(next)
  }

  async function signOut() {
    if (typeof window !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY)
    }
    clearActiveCookies()
    setUsageUser(null)
    try {
      await closeSession()
    } finally {
      userRef.current = null
      setUser(null)
      setError(null)
      setStatus('signed_out')
    }
  }

  return (
    <AuthContext.Provider value={{
      user, status, isLoading, error,
      role, isOwner, isManager,
      locationId, orgId,
      setActiveMembership, signOut, retry: () => retryRef.current(),
    }}>
      {children}
    </AuthContext.Provider>
  )
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>')
  return ctx
}
