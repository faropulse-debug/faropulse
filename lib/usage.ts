import { MAX_FIRST_NUMBER_MS, type UsageEvent } from '@/lib/usage-events'

const LOGIN_AT_KEY = 'faro_login_at'

interface UsageDetail {
  locationId?: string | null
  detail?:     string
  ms?:         number
}

/** Registra un evento de uso. No espera respuesta y nunca falla: la app sigue igual. */
export function trackUsage(event: UsageEvent, { locationId, detail, ms }: UsageDetail = {}): void {
  try {
    // keepalive: el evento sale aunque la página cambie enseguida.
    fetch('/api/usage', {
      method:    'POST',
      headers:   { 'Content-Type': 'application/json' },
      body:      JSON.stringify({ event, location_id: locationId ?? undefined, detail, ms }),
      keepalive: true,
    })?.catch(() => {})
  } catch {
    // Sin registro, pero sin molestar.
  }
}

/** Marca el ingreso en esta pestaña del navegador y lo registra. */
export function trackLogin(): void {
  try { sessionStorage.setItem(LOGIN_AT_KEY, String(Date.now())) } catch { /* sin storage no hay medición */ }
  trackUsage('ingreso')
}

/** Registra, una sola vez por ingreso, cuánto tardó en verse el primer número. */
export function trackFirstNumber(locationId: string): void {
  try {
    const loginAt = Number(sessionStorage.getItem(LOGIN_AT_KEY))
    if (!loginAt) return
    sessionStorage.removeItem(LOGIN_AT_KEY)
    const ms = Date.now() - loginAt
    if (ms >= 0 && ms <= MAX_FIRST_NUMBER_MS) trackUsage('primer_numero', { locationId, ms })
  } catch { /* ídem */ }
}

/** Un importe, un porcentaje o un número con separador de miles. No un año ni una fecha. */
const FIGURE = /\$\s?-?\d|\d\s?%|\d\.\d{3}(?!\d)/

/** true si el texto en pantalla ya muestra algún número del tablero. */
export function hasFigure(text: string | null | undefined): boolean {
  return FIGURE.test(text ?? '')
}
