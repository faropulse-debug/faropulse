import { MAX_FIRST_NUMBER_MS, type UsageEvent } from '@/lib/usage-events'

const LOGIN_AT_KEY = 'faro_login_at'
const USER_KEY     = 'faro_usage_user'
const PENDING_KEY  = 'faro_usage_pending'
/** Tope de errores guardados en el navegador: quedan los más nuevos. */
const MAX_PENDING  = 20

interface UsageDetail {
  locationId?: string | null
  detail?:     string
  ms?:         number
}
interface SessionError { at: number; location_id?: string; detail?: string }
interface PendingError extends SessionError { user: string }

function send(body: object): Promise<Response> | undefined {
  // keepalive: el evento sale aunque la página cambie enseguida.
  return fetch('/api/usage', {
    method:    'POST',
    headers:   { 'Content-Type': 'application/json' },
    body:      JSON.stringify(body),
    keepalive: true,
  })
}

function readPending(): PendingError[] {
  try {
    const stored = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]')
    return Array.isArray(stored) ? stored : []
  } catch { return [] }
}

function writePending(pending: PendingError[]): void {
  if (pending.length > 0) localStorage.setItem(PENDING_KEY, JSON.stringify(pending.slice(-MAX_PENDING)))
  else localStorage.removeItem(PENDING_KEY)
}

/** Sin sesión el servidor no sabe quién es: el error espera al próximo ingreso de esa persona. */
function keepForNextLogin(error: SessionError): void {
  try {
    const user = localStorage.getItem(USER_KEY)
    if (user) writePending([...readPending(), { user, ...error }])
  } catch { /* sin storage no se guarda */ }
}

function sendSessionError({ at, location_id, detail }: SessionError): void {
  const keep = () => keepForNextLogin({ at, location_id, detail })
  send({ event: 'error_sesion', location_id, detail, at })
    ?.then(res => { if (res.status === 401 || res.status >= 500) keep() }, keep)
}

/** Registra un evento de uso. No espera respuesta y nunca falla: la app sigue igual. */
export function trackUsage(event: UsageEvent, { locationId, detail, ms }: UsageDetail = {}): void {
  try {
    const location_id = locationId ?? undefined
    if (event === 'error_sesion') sendSessionError({ at: Date.now(), location_id, detail })
    else send({ event, location_id, detail, ms })?.catch(() => {})
  } catch {
    // Sin registro, pero sin molestar.
  }
}

/** Marca el ingreso en esta pestaña del navegador, lo registra y manda los errores guardados de esa persona. */
export function trackLogin(userId: string): void {
  try { sessionStorage.setItem(LOGIN_AT_KEY, String(Date.now())) } catch { /* sin storage no hay medición */ }
  trackUsage('ingreso')
  try {
    localStorage.setItem(USER_KEY, userId)
    const pending = readPending()
    writePending(pending.filter(p => p.user !== userId))
    pending.filter(p => p.user === userId).forEach(sendSessionError)
  } catch { /* ídem */ }
}

/** Registra, una sola vez por ingreso, cuánto tardaron en llegar las ventas al tablero. */
export function trackFirstNumber(locationId: string): void {
  try {
    const loginAt = Number(sessionStorage.getItem(LOGIN_AT_KEY))
    if (!loginAt) return
    sessionStorage.removeItem(LOGIN_AT_KEY)
    const ms = Date.now() - loginAt
    if (ms >= 0 && ms <= MAX_FIRST_NUMBER_MS) trackUsage('primer_numero', { locationId, ms })
  } catch { /* ídem */ }
}
