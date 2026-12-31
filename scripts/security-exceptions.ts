export type SecurityRule = 'RLS_OFF' | 'NO_POLICIES' | 'ANON_PUBLIC_ROLE' | 'USING_TRUE'

export interface SecurityException {
  table: string
  rule: SecurityRule
  policyName?: string
  expectedRoles?: string[]
  reason: string
}

export const SECURITY_EXCEPTIONS: SecurityException[] = [
  { table: 'usage_events', rule: 'NO_POLICIES', reason: 'Registro de uso: lo escribe y lo lee solo el servidor (service_role)' },
  { table: 'platform_admins', rule: 'NO_POLICIES', reason: 'Administradores de plataforma: solo el servidor (service_role)' },
  { table: 'calendar_context', rule: 'USING_TRUE', expectedRoles: ['authenticated'], reason: 'Tabla de feriados global (sin columna tenant) que debe ser leíble por cualquier sesión' }
]
