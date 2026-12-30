/**
 * Eventos del registro de uso y los detalles que admite cada uno. Es la misma lista
 * que valida la base (usage_events_shape_check): nunca lleva números del negocio.
 */
export const USAGE_EVENTS = {
  ingreso:       [],
  local_elegido: [],
  pestana:       ['resumen', 'operacion', 'pnl', 'inversion', 'descuentos'],
  sin_acceso:    ['sin_locales', 'seccion'],
  error_sesion:  ['sesion', 'locales', 'local_sin_configurar'],
  primer_numero: [],
} as const

export type UsageEvent = keyof typeof USAGE_EVENTS

/** Eventos que no dicen nada sin un local. */
export const LOCATION_EVENTS: readonly UsageEvent[] = ['local_elegido', 'pestana', 'primer_numero']

/** Tope del tiempo al primer número: más que esto, la persona se fue a otra cosa. */
export const MAX_FIRST_NUMBER_MS = 1_800_000

/** Un error de sesión guardado en el navegador conserva su fecha hasta este límite. */
export const MAX_ERROR_AGE_MS = 30 * 86_400_000
