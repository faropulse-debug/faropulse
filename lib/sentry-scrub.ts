/**
 * Lo que nunca sale hacia el registro de errores: el cuerpo de los pedidos (claves, ventas),
 * las cookies de la sesión, y los códigos que van en un enlace, después del # o sueltos.
 */
const SECRET_HEADERS = /^(cookie|set-cookie|authorization|apikey)$/i

const clean = (text: string) => text.replace(/(\/[^\s#"']*)#[^\s"']+/g, '$1').replace(/\b[0-9a-f]{64}\b/gi, '[código]')

function walk(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return clean(value)
  if (depth > 12 || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(v => walk(v, depth + 1))
  if (Object.getPrototypeOf(value) !== Object.prototype) return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, depth + 1)]))
}

export function scrubEvent<T extends object>(event: T): T {
  // Uso interno del SDK, no se envía: tiene objetos vivos que no hay que copiar.
  const { sdkProcessingMetadata, ...rest } = event as T & { sdkProcessingMetadata?: unknown }
  const out = walk(rest) as { request?: { data?: unknown; cookies?: unknown; headers?: Record<string, unknown> } }
  if (out.request) {
    delete out.request.data
    delete out.request.cookies
    for (const name of Object.keys(out.request.headers ?? {})) if (SECRET_HEADERS.test(name)) delete out.request.headers![name]
  }
  return { ...out, ...(sdkProcessingMetadata === undefined ? {} : { sdkProcessingMetadata }) } as T
}
