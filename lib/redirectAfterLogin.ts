import type { Membership } from '@/types/auth'

/**
 * Determines where to send a user after a successful login,
 * based on their active memberships.
 */
export function getRedirectPath(_memberships: Membership[]): string {
  // Always land on role-select, even with a single membership — the user
  // picks their local every time (Netflix-style), for identity and context.
  return '/role-select'
}

/** ¿Va a la pantalla de la plataforma? Si no se puede saber, sigue el camino de todos. */
export async function isPlatformLogin(): Promise<boolean> {
  try {
    const res = await fetch('/api/plataforma/acceso', { cache: 'no-store' })
    return res.ok && (await res.json()).plataforma === true
  } catch {
    return false
  }
}
