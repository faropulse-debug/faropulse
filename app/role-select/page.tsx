'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { ChevronRight, History, Store, Users } from 'lucide-react'
import { trackUsage } from '@/lib/usage'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { TEAM_MANAGE_ROLES } from '@/lib/authz'
import { ROLE_LABELS } from '@/lib/role-labels'
import type { Membership, Role } from '@/types/auth'

// BACKGROUND

function SceneBackground() {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 0, overflow: 'hidden' }}>
      {/* Base dark */}
      <div style={{
        position: 'absolute', inset: 0,
        background: 'linear-gradient(160deg, #0b0d0f 0%, #0e1014 40%, #0a0c10 100%)',
      }} />
      {/* Amber nebula left */}
      <div style={{
        position: 'absolute',
        width: '55vw', height: '55vw',
        top: '-10vw', left: '-8vw',
        background: 'radial-gradient(circle, rgba(245,130,10,0.065) 0%, transparent 68%)',
        filter: 'blur(40px)',
      }} />
      {/* Blue nebula right */}
      <div style={{
        position: 'absolute',
        width: '50vw', height: '50vw',
        bottom: '-10vw', right: '-5vw',
        background: 'radial-gradient(circle, rgba(80,140,220,0.055) 0%, transparent 68%)',
        filter: 'blur(40px)',
      }} />
      {/* Center ambient */}
      <div style={{
        position: 'absolute',
        width: '40vw', height: '30vw',
        top: '30%', left: '30%',
        background: 'radial-gradient(ellipse, rgba(245,130,10,0.025) 0%, transparent 65%)',
        filter: 'blur(30px)',
      }} />
      {/* Vignette */}
      <div style={{
        position: 'absolute', inset: 0,
        background: 'radial-gradient(ellipse at center, transparent 40%, rgba(0,0,0,0.72) 100%)',
      }} />
      {/* Top scan line */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: '1px',
        background: 'linear-gradient(90deg, transparent 0%, rgba(245,130,10,0.35) 50%, transparent 100%)',
      }} />
    </div>
  )
}

// ICONS

function CompassIcon({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none">
      <circle cx="20" cy="20" r="17" stroke="rgba(245,130,10,0.5)" strokeWidth="1.5" />
      <circle cx="20" cy="20" r="3" fill="#f5820a" />
      <polygon points="20,6 22.5,18 20,17 17.5,18" fill="#f5820a" opacity="0.9" />
      <polygon points="20,34 17.5,22 20,23 22.5,22" fill="rgba(245,130,10,0.4)" />
      <polygon points="6,20 18,17.5 17,20 18,22.5" fill="rgba(255,255,255,0.35)" />
      <polygon points="34,20 22,22.5 23,20 22,17.5" fill="rgba(255,255,255,0.2)" />
    </svg>
  )
}

function PanelIcon({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none">
      <rect x="4" y="4" width="32" height="32" rx="5" stroke="rgba(100,160,240,0.5)" strokeWidth="1.5" />
      <rect x="4" y="4" width="15" height="32" rx="5" fill="rgba(100,160,240,0.08)" />
      <line x1="19" y1="4" x2="19" y2="36" stroke="rgba(100,160,240,0.3)" strokeWidth="1" />
      <rect x="8" y="9" width="7" height="2" rx="1" fill="rgba(100,160,240,0.6)" />
      <rect x="8" y="14" width="7" height="2" rx="1" fill="rgba(100,160,240,0.4)" />
      <rect x="8" y="19" width="7" height="2" rx="1" fill="rgba(100,160,240,0.3)" />
      <rect x="23" y="9" width="10" height="5" rx="2" fill="rgba(100,160,240,0.15)" stroke="rgba(100,160,240,0.3)" strokeWidth="1" />
      <rect x="23" y="18" width="10" height="5" rx="2" fill="rgba(100,160,240,0.15)" stroke="rgba(100,160,240,0.3)" strokeWidth="1" />
      <rect x="23" y="27" width="10" height="5" rx="2" fill="rgba(100,160,240,0.15)" stroke="rgba(100,160,240,0.3)" strokeWidth="1" />
    </svg>
  )
}

function UploadIcon({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none">
      <path d="M12 28.5h16c3.6 0 6.5-2.8 6.5-6.4 0-3.2-2.3-5.9-5.4-6.3C27.9 10.4 23.9 7 19 7c-5.6 0-10.2 4.4-10.5 10-3.2.8-5.5 3.5-5.5 6.9 0 3.9 3.1 4.6 7 4.6" stroke="rgba(245,130,10,0.52)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 30V17" stroke="#f5820a" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M15.5 21.5 20 17l4.5 4.5" stroke="#f5820a" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="20" r="17" stroke="rgba(245,130,10,0.16)" strokeWidth="1" />
    </svg>
  )
}

function LockIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5.5 7V5.2A2.5 2.5 0 0 1 8 2.7a2.5 2.5 0 0 1 2.5 2.5V7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  )
}

// WORDMARK

function Wordmark() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      {/* Pulse dot */}
      <div style={{
        width: '8px', height: '8px', borderRadius: '50%',
        background: '#f5820a',
        boxShadow: '0 0 10px rgba(245,130,10,0.8), 0 0 20px rgba(245,130,10,0.4)',
        animation: 'fp-pulse-dot 2s ease-in-out infinite',
      }} />
      <span style={{
        fontFamily: 'var(--font-display)',
        fontWeight: 700,
        fontSize: '1.35rem',
        letterSpacing: '0.2em',
        color: 'rgba(255,255,255,0.92)',
        textTransform: 'uppercase',
      }}>
        FARO<span style={{ color: '#f5820a' }}>PULSE</span>
      </span>
    </div>
  )
}

// CARDS

function locationName(membership: Membership) {
  return membership.location?.name?.trim() || 'No configurado'
}

interface LocationCardProps {
  membership: Membership
  isLast: boolean
  onClick: () => void
}

function LocationCard({ membership, isLast, onClick }: LocationCardProps) {
  return (
    <button
      onClick={onClick}
      className={`group flex w-full cursor-pointer items-center gap-4 rounded-2xl border p-5 text-left transition-colors hover:border-[#f5820a] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f5820a] sm:gap-5 sm:p-6 ${isLast
        ? 'border-[#f5820a]/60 bg-[#f5820a]/[0.08]'
        : 'border-white/15 bg-white/[0.04]'}`}
    >
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#f5820a]/10 text-[#ffa346]">
        <Store aria-hidden size={26} strokeWidth={1.6} />
      </span>
      <span className="min-w-0 grow">
        <span className="block text-lg font-semibold leading-tight wrap-anywhere sm:text-xl">
          {locationName(membership)}
        </span>
        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-medium text-white/75">{ROLE_LABELS[membership.role]}</span>
          {isLast && (
            <span className="inline-flex items-center gap-1.5 text-[#ffad59]">
              <History aria-hidden size={15} />
              Último usado
            </span>
          )}
        </span>
      </span>
      <ChevronRight aria-hidden className="shrink-0 text-white/60 group-hover:text-[#ffa346]" size={20} />
    </button>
  )
}

interface RoleCardProps {
  icon: ReactNode
  title: string
  description: string
  accentColor: string
  accentGlow: string
  onClick: () => void
  disabled?: boolean
}

function RoleCard({ icon, title, description, accentColor, accentGlow, onClick, disabled }: RoleCardProps) {
  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className="grid w-full grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 p-4 min-[900px]:flex min-[900px]:flex-col min-[900px]:items-start min-[900px]:gap-5 min-[900px]:px-7 min-[900px]:py-8"
      style={{
        position: 'relative',
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.07)',
        borderRadius: '16px',
        backdropFilter: 'blur(20px)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.65 : 1,
        textAlign: 'left',
        transition: 'transform 0.2s, border-color 0.2s, background 0.2s, box-shadow 0.2s',
      }}
      onMouseEnter={e => {
        if (disabled) return
        const el = e.currentTarget
        el.style.transform = 'translateY(-4px)'
        el.style.borderColor = `${accentColor}55`
        el.style.background = 'rgba(255,255,255,0.055)'
        el.style.boxShadow = `0 20px 60px rgba(0,0,0,0.4), 0 0 30px ${accentGlow}`
      }}
      onMouseLeave={e => {
        if (disabled) return
        const el = e.currentTarget
        el.style.transform = 'translateY(0)'
        el.style.borderColor = 'rgba(255,255,255,0.07)'
        el.style.background = 'rgba(255,255,255,0.03)'
        el.style.boxShadow = 'none'
      }}
    >
      {/* Top accent line */}
      <div style={{
        position: 'absolute', top: 0, left: '20%', right: '20%', height: '1px',
        background: `linear-gradient(90deg, transparent, ${accentColor}, transparent)`,
        opacity: 0.6,
      }} />

      {/* Icon */}
      <div className="row-span-3">{icon}</div>

      {/* Title */}
      <div style={{
        fontFamily: 'var(--font-display)',
        fontWeight: 700,
        fontSize: '1.05rem',
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: accentColor,
      }}>
        {title}
      </div>

      <div className="hidden h-px w-full bg-white/10 min-[900px]:block" />

      {/* Description */}
      <div style={{
        fontFamily: 'var(--font-body)',
        fontWeight: 300,
        fontSize: '0.82rem',
        lineHeight: 1.65,
        color: 'rgba(255,255,255,0.75)',
      }}>
        {description}
      </div>

      {/* Action */}
      <div style={{
        marginTop: 'auto',
        paddingTop: '6px',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        fontFamily: 'var(--font-display)',
        fontSize: '0.65rem',
        letterSpacing: '0.18em',
        textTransform: 'uppercase',
        color: accentColor,
        fontWeight: 600,
      }}>
        {disabled ? (
          <>
            <LockIcon size={14} />
            <span>Sin acceso</span>
          </>
        ) : (
          <>
            <span>Continuar</span>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 7h10M8 3l4 4-4 4" stroke={accentColor} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </>
        )}
      </div>
    </button>
  )
}

// SESSION PROBLEM

interface SessionProblemProps {
  message: string
  onRetry?: () => void
  onSignOut: () => void
}

function SessionProblem({ message, onRetry, onSignOut }: SessionProblemProps) {
  const buttonStyle = {
    padding: '12px 24px',
    borderRadius: '10px',
    cursor: 'pointer',
    fontFamily: 'var(--font-display)',
    fontSize: '0.72rem',
    letterSpacing: '0.12em',
    textTransform: 'uppercase',
  } as const

  return (
    <div role="alert" style={{ textAlign: 'center' }}>
      <p style={{
        fontFamily: 'var(--font-body)',
        fontWeight: 300,
        fontSize: '0.85rem',
        color: 'rgba(255,255,255,0.7)',
        margin: '0 0 24px',
      }}>
        {message}
      </p>
      <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
        {onRetry && (
          <button onClick={onRetry} style={{
            ...buttonStyle,
            background: 'rgba(245,130,10,0.12)',
            border: '1px solid rgba(245,130,10,0.45)',
            color: '#f5820a',
          }}>
            Reintentar
          </button>
        )}
        <button onClick={onSignOut} style={{
          ...buttonStyle,
          background: 'transparent',
          border: '1px solid rgba(255,255,255,0.16)',
          color: 'rgba(255,255,255,0.7)',
        }}>
          Salir
        </button>
      </div>
    </div>
  )
}

// MAIN PAGE

export type ModuleKey = 'business' | 'operations' | 'upload' | 'team'

export interface ModuleDef {
  key: ModuleKey
  icon: ReactNode
  title: string
  description: string
  href: string
  accentColor: string
  accentGlow: string
}

export const MODULES: ModuleDef[] = [
  {
    key: 'business',
    icon: <CompassIcon size={42} />,
    title: 'Datos de Negocio',
    description: 'Rentabilidad, P&L, inversión y descuentos',
    href: '/dashboard/owner/v2?modulo=negocio',
    accentColor: '#f5820a',
    accentGlow: 'rgba(245,130,10,0.16)',
  },
  {
    key: 'operations',
    icon: <PanelIcon size={42} />,
    title: 'Datos Operativos',
    description: 'Operación del día, ventas y mix de canales',
    href: '/dashboard/owner/v2?modulo=operaciones',
    accentColor: '#64a0f0',
    accentGlow: 'rgba(100,160,240,0.16)',
  },
  {
    key: 'upload',
    icon: <UploadIcon size={42} />,
    title: 'Carga de Información',
    description: 'Subir datos de ventas y P&L',
    href: '/dashboard/upload',
    accentColor: '#f5820a',
    accentGlow: 'rgba(245,130,10,0.16)',
  },
  {
    key: 'team',
    icon: <Users aria-hidden size={42} strokeWidth={1.2} color="#64a0f0" />,
    title: 'Equipo',
    description: 'Invitar personas y ver quién tiene acceso',
    href: '/dashboard/equipo',
    accentColor: '#64a0f0',
    accentGlow: 'rgba(100,160,240,0.16)',
  },
]

// UI-only visibility check for module tiles — answers what a role SEES, not
// what it's allowed to DO. See lib/page-access.ts for the server-side gate
// each module's target route (href above) enforces;
// tests/page-access-consistency.test.ts asserts this stays a subset of that
// gate, so a role is never shown an enabled tile for a page it gets bounced
// from.
export function canAccessModule(role: Role | undefined, module: ModuleKey): boolean {
  if (!role) return false

  if (module === 'team') return TEAM_MANAGE_ROLES.includes(role)
  if (role === 'owner' || role === 'super_admin') return true
  if (role === 'manager') return module !== 'upload'
  if (role === 'encargado' || role === 'staff') return module === 'operations'

  return false
}

export default function RoleSelectPage() {
  const router = useRouter()
  const { user, status, isLoading, error, setActiveMembership, signOut, retry } = useAuth()
  const [selectedMembershipId, setSelectedMembershipId] = useState<string | null>(null)

  const memberships = user?.memberships ?? []
  const singleLocation = memberships.length === 1
  const selectedMembership = singleLocation
    ? memberships[0]
    : memberships.find(m => m.id === selectedMembershipId)
  // El equipo lo maneja solo el dueño: a los demás no se les muestra ni bloqueado.
  const modules = MODULES.filter(m => m.key !== 'team' || canAccessModule(selectedMembership?.role, 'team'))

  const hasNoLocations = status === 'ready' && user?.memberships.length === 0
  useEffect(() => {
    if (hasNoLocations) trackUsage('sin_acceso', { detail: 'sin_locales' })
  }, [hasNoLocations])

  function activate(membershipId: string) {
    setActiveMembership(membershipId)
    trackUsage('local_elegido', { locationId: memberships.find(m => m.id === membershipId)?.location_id })
  }

  function handleSelectMembership(membershipId: string) {
    activate(membershipId)
    setSelectedMembershipId(membershipId)
  }

  function handleSelectModule(href: string) {
    // El paso directo también necesita la selección activa antes de navegar.
    if (singleLocation) activate(memberships[0].id)
    router.push(href)
  }

  const firstName = user?.profile.full_name?.trim().split(/\s+/)[0]
  const isModuleStep = Boolean(selectedMembership)
  // Without a loaded user there is no answer about access: never say "sin acceso".
  const isBlocked = !isLoading && !user

  return (
    <div style={{ position: 'relative', minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <SceneBackground />

      <div style={{ position: 'relative', zIndex: 1, width: '100%', maxWidth: isModuleStep ? '1040px' : '960px', padding: '40px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>

        {/* Logo */}
        <div className="mb-7 sm:mb-12">
          <Wordmark />
        </div>

        {/* Welcome headline */}
        <div style={{ textAlign: 'center', marginBottom: '14px' }}>
          <h1 style={{
            fontFamily: 'var(--font-display)',
            fontWeight: 600,
            fontSize: 'clamp(1.6rem, 6vw, 2rem)',
            overflowWrap: 'anywhere',
            letterSpacing: '0.04em',
            color: 'rgba(255,255,255,0.88)',
            margin: 0,
          }}>
            {isLoading ? 'Cargando...' : firstName && !firstName.includes('@') ? `Bienvenido, ${firstName}` : 'Bienvenido'}
          </h1>
        </div>

        <h2 style={{
          fontFamily: 'var(--font-display)',
          fontWeight: 500,
          fontSize: '1.25rem',
          letterSpacing: '0.03em',
          color: 'rgba(255,255,255,0.58)',
          margin: '0 0 clamp(24px, 5vw, 42px)',
          textAlign: 'center',
          overflowWrap: 'anywhere',
        }}>
          {selectedMembership ? `¿Qué querés hacer en ${locationName(selectedMembership)}?` : '¿En qué local querés trabajar?'}
        </h2>

        {isLoading ? (
          <p style={{
            fontFamily: 'var(--font-body)',
            fontWeight: 300,
            fontSize: '0.85rem',
            color: 'rgba(255,255,255,0.5)',
            textAlign: 'center',
          }}>
            {status === 'resolving' ? 'Confirmando tu sesión...' : 'Cargando locales...'}
          </p>
        ) : isBlocked ? (
          <SessionProblem
            message={status === 'signed_out' ? 'Tu sesión se cerró.' : error ?? 'No pudimos cargar tus locales.'}
            onRetry={status === 'signed_out' ? undefined : retry}
            onSignOut={signOut}
          />
        ) : memberships.length === 0 ? (
          <p style={{
            fontFamily: 'var(--font-body)',
            fontWeight: 300,
            fontSize: '0.85rem',
            color: 'rgba(255,255,255,0.5)',
            textAlign: 'center',
          }}>
            No tenés acceso a ningún local. Contactá al administrador.
          </p>
        ) : isModuleStep ? (
          <>
            {!singleLocation && (
              <button
                onClick={() => setSelectedMembershipId(null)}
                className="mb-4 cursor-pointer self-start py-2 text-sm text-white/70 hover:text-[#ffa346]"
              >
                ← Volver
              </button>
            )}

            <div className="grid w-full max-w-lg gap-3 min-[900px]:max-w-none min-[900px]:auto-cols-fr min-[900px]:grid-flow-col min-[900px]:gap-6">
              {modules.map(module => {
                const hasAccess = canAccessModule(selectedMembership?.role, module.key)

                return (
                  <RoleCard
                    key={module.key}
                    icon={module.icon}
                    title={module.title}
                    description={module.description}
                    accentColor={module.accentColor}
                    accentGlow={module.accentGlow}
                    onClick={() => handleSelectModule(module.href)}
                    disabled={!hasAccess}
                  />
                )
              })}
            </div>
          </>
        ) : (
          <div className="flex w-full max-w-xl flex-col gap-4">
            {memberships.map(m => (
              <LocationCard
                key={m.id}
                membership={m}
                isLast={m.id === user?.lastMembership?.id}
                onClick={() => handleSelectMembership(m.id)}
              />
            ))}
          </div>
        )}

        {/* Sign out */}
        {!isBlocked && <button
          onClick={signOut}
          className="mt-7 cursor-pointer px-4 py-2 text-sm text-white/60 transition-colors hover:text-white sm:mt-12"
        >
          Cerrar sesión
        </button>}
      </div>
    </div>
  )
}
