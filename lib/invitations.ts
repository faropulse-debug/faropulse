import type { Role } from '@/types/auth'

/** Lo que se le muestra a quien abre el enlace. Solo una invitación vigente trae datos. */
export type InvitationInfo =
  | { estado: 'usada' | 'vencida' | 'no_existe' }
  | { estado: 'vigente'; cliente: string; nombre: string; locales: { nombre: string; rol: Role }[] }

/** Lo que devuelve invitation_info(). Ni el correo ni si ya tiene cuenta salen del servidor. */
export type InvitationRow = InvitationInfo & { correo?: string; tiene_cuenta?: boolean }

export const MIN_PASSWORD = 8

/** El código va después del #: el navegador no se lo manda al servidor, y no queda en registros. */
export const invitationUrl = (token: string) => `${window.location.origin}/invitacion#${token}`

/** Un código bien formado, o null. */
export const readToken = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) ? value : null
