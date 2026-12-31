import { readFileSync } from 'node:fs'
import * as Sentry from '@sentry/node'
import { expect, it } from 'vitest'
import { scrubEvent } from '@/lib/sentry-scrub'

const TOKEN = 'a1'.repeat(32), CLAVE = 'mi-clave-secreta', SESION = 'sb-sesion'

it('ni la clave, ni la sesión, ni el código del enlace salen en un evento', () => {
  const event = scrubEvent({
    message: `falló https://app.test/invitacion#${TOKEN}`,
    request: { url: `https://app.test/invitacion#${TOKEN}`, data: { token: TOKEN, password: CLAVE }, cookies: { a: SESION }, headers: { Cookie: SESION, Authorization: SESION, 'User-Agent': 'x' } },
    breadcrumbs: [{ category: 'navigation', data: { from: '/login', to: `/invitacion#${TOKEN}` } }],
    contexts: { trace: { data: { 'url.full': `https://app.test/invitacion#${TOKEN}`, 'http.request.header.cookie.faro_role': SESION, 'http.request.method': 'GET' } } },
    spans: [{ description: `POST ${TOKEN}` }],
  })
  const sent = JSON.stringify(event)
  for (const secret of [TOKEN, CLAVE, SESION]) expect(sent).not.toContain(secret)
  expect(event.request).toEqual({ url: 'https://app.test/invitacion', headers: { 'User-Agent': 'x' } })
  expect(event.contexts.trace.data).toEqual({ 'url.full': 'https://app.test/invitacion', 'http.request.method': 'GET' })
  expect(event.breadcrumbs[0].data).toEqual({ from: '/login', to: '/invitacion' })
})

it('con el SDK real, las cookies de un pedido no llegan a la traza', async () => {
  const sent: string[] = []
  Sentry.init({
    dsn: 'https://x@example.invalid/1', tracesSampleRate: 1, sendDefaultPii: true, beforeSendTransaction: scrubEvent,
    transport: () => ({ send: async envelope => { sent.push(JSON.stringify(envelope)); return {} }, flush: async () => true }),
  })
  Sentry.startSpan({ name: 'GET /x', attributes: { ...Sentry.httpHeadersToSpanAttributes({ cookie: 'faro_role=owner-prueba; faro_location=local-prueba' }, true) } }, () => {})
  await Sentry.flush(2000)
  await Sentry.close()
  expect(sent.join()).toContain('GET /x')
  expect(sent.join()).not.toMatch(/owner-prueba|local-prueba/)
})

it.each(['instrumentation-client.ts', 'sentry.server.config.ts', 'sentry.edge.config.ts'])('%s limpia errores y trazas', file => {
  const config = readFileSync(file, 'utf8')
  expect(config).toContain('beforeSend: scrubEvent')
  expect(config).toContain('beforeSendTransaction: scrubEvent')
  expect(config).toContain('sendDefaultPii: false')
})
