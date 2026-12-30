/**
 * Eventos del registro de uso y los detalles que admite cada uno. Es la misma lista
 * que valida la base (usage_events_shape_check), que además ya admite error_sesion y
 * primer_numero. Nunca lleva números del negocio.
 */
export const USAGE_EVENTS = {
  ingreso:       [],
  local_elegido: [],
  pestana:       ['resumen', 'operacion', 'pnl', 'inversion', 'descuentos'],
  sin_acceso:    ['sin_locales', 'seccion'],
} as const

export type UsageEvent = keyof typeof USAGE_EVENTS

/** Eventos que no dicen nada sin un local. */
export const LOCATION_EVENTS: readonly UsageEvent[] = ['local_elegido', 'pestana']
