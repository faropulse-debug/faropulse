import type { Role } from '@/types/auth'

/** Cómo se muestra cada rol en pantalla. Los valores internos no cambian. */
export const ROLE_LABELS: Record<Role, string> = {
  owner:       'Dueño',
  manager:     'Gerente',
  encargado:   'Encargado',
  staff:       'Equipo',
  super_admin: 'Super admin',
}
