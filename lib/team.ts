import type { Role } from '@/types/auth'

/** Lo que el dueño puede dar. Otro dueño lo suma el administrador. */
export const TEAM_ROLES = ['manager', 'encargado', 'staff'] as const satisfies readonly Role[]

export interface Access { local: string; rol: Role }
export interface TeamMember { id: string; nombre: string; correo: string; accesos: Access[] }
export interface TeamInvitation extends TeamMember { vencida: boolean }
/** Lo que devuelve team_overview(). */
export interface TeamOverview {
  cliente: string
  locales: { id: string; nombre: string }[]
  personas: TeamMember[]
  pendientes: TeamInvitation[]
}

/** Una fila de team_changes(). Sin rol: sin acceso. */
export interface TeamChange { id: number; fecha: string; persona: string; local: string; antes: Role | null; ahora: Role | null; quien: string }

/** Los errores P0001 traen un texto pensado para mostrarlo; de los demás no se muestra nada interno. */
export const teamError = (error: { code?: string; message?: string }) =>
  error.code === 'P0001' && error.message ? error.message : 'No se pudo completar. Actualizá la lista y probá de nuevo.'
