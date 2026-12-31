import { MAX_FIRST_NUMBER_MS, type UsageEvent } from '@/lib/usage-events'

const LOGIN_AT_KEY = 'faro_login_at'
const USER_KEY     = 'faro_usage_user'
const PENDING_KEY  = 'faro_usage_pending'
/** Tope de errores guardados en el navegador: quedan los más nuevos. */
const MAX_PENDING  = 20

interface UsageDetail { locationId?: string | null; detail?: string; ms?: number }
interface PendingError { user: string; at: number; location_id?: string; detail?: string }

function send(body: object): Promise<Response> | undefined {
  // keepalive: el evento sale aunque la página cambie enseguida.
  return fetch('/api/usage', {
    method:    'POST',
    headers:   { 'Content-Type': 'application/json' },
    body:      JSON.stringify(body),
    keepalive: true,
  })
}

/** Registra un evento de uso. No espera respuesta y nunca falla: la app sigue igual. */
export function trackUsage(event: Exclude<UsageEvent, 'error_sesion'>, { locationId, detail, ms }: UsageDetail = {}): void {
  try {
    send({ event, location_id: locationId ?? undefined, detail, ms })?.catch(() => {})
  } catch {
    // Sin registro, pero sin molestar.
  }
}

// ── Errores de sesión ────────────────────────────────────────────────────────
//
// Con la sesión vencida el servidor no sabe de quién es el error. Por eso se guarda en el
// navegador apenas ocurre, con su persona y su fecha, y se borra cuando el servidor
// contesta que lo registró. Lo que quede sale en el próximo ingreso de esa persona.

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

function sendError(error: PendingError): void {
  // El servidor contesta 409 si la sesión ya es de otra persona: queda guardado para la suya.
  send({ event: 'error_sesion', ...error })?.then(res => {
    // 400 y 403: el servidor no lo va a aceptar nunca.
    if (!res.ok && res.status !== 400 && res.status !== 403) return
    writePending(readPending().filter(p => p.user !== error.user || p.at !== error.at))
  }).catch(() => {})
}

/** De quién es la sesión de este navegador ahora. */
export function getUsageUser(): string | null {
  try { return localStorage.getItem(USER_KEY) } catch { return null }
}

/**
 * Registra un error de sesión o de carga de locales, aunque la sesión ya no valga. `user` es
 * quien hizo la consulta que falló: al contestar, en el navegador puede haber otra persona.
 */
export function trackSessionError(detail: string, user: string | null, locationId?: string | null): void {
  try {
    // Sin nadie que haya entrado en este navegador no hay a quién atribuirlo.
    if (!user) return
    const error = { user, at: Date.now(), location_id: locationId ?? undefined, detail }
    writePending([...readPending(), error])
    sendError(error)
  } catch { /* ídem */ }
}

/** Anota de quién es la sesión de este navegador; null al cerrarla. */
export function setUsageUser(userId: string | null): void {
  try {
    if (userId) localStorage.setItem(USER_KEY, userId)
    else localStorage.removeItem(USER_KEY)
  } catch { /* ídem */ }
}

// ── Ingreso y primer número ──────────────────────────────────────────────────

/** Registra el ingreso, empieza a medir y manda los errores guardados de esa persona. */
export function trackLogin(userId: string): void {
  setUsageUser(userId)
  try { sessionStorage.setItem(LOGIN_AT_KEY, String(Date.now())) } catch { /* sin storage no hay medición */ }
  trackUsage('ingreso')
  try { readPending().filter(p => p.user === userId).forEach(sendError) } catch { /* ídem */ }
}

const readLoginAt = () => { try { return sessionStorage.getItem(LOGIN_AT_KEY) } catch { return null } }

/**
 * Se llama al pedir las ventas y devuelve qué hacer cuando llegan: registrar, una sola vez por
 * ingreso, cuánto tardaron. Si en el medio hubo otro ingreso, esa respuesta no lo mide.
 */
export function firstNumberTimer(locationId: string): () => void {
  const loginAt = readLoginAt()
  return () => {
    if (!loginAt || readLoginAt() !== loginAt) return
    try { sessionStorage.removeItem(LOGIN_AT_KEY) } catch { return }
    const ms = Date.now() - Number(loginAt)
    if (ms >= 0 && ms <= MAX_FIRST_NUMBER_MS) trackUsage('primer_numero', { locationId, ms })
  }
}
