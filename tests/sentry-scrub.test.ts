import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { scrubEvent } from '@/lib/sentry-scrub'

const TOKEN = 'a1'.repeat(32), CLAVE = 'mi-clave-secreta', SESION = 'sb-sesion'

it('ni la clave, ni la sesión, ni el código del enlace salen en un evento', () => {
  const event = scrubEvent({
    message: `falló https://app.test/invitacion#${TOKEN}`,
    request: { url: `https://app.test/invitacion#${TOKEN}`, data: { token: TOKEN, password: CLAVE }, cookies: { a: SESION }, headers: { Cookie: SESION, Authorization: SESION, 'User-Agent': 'x' } },
    breadcrumbs: [{ category: 'navigation', data: { from: '/login', to: `/invitacion#${TOKEN}` } }],
    contexts: { trace: { data: { 'url.full': `https://app.test/invitacion#${TOKEN}` } } },
    spans: [{ description: `POST ${TOKEN}` }],
  })
  const sent = JSON.stringify(event)
  for (const secret of [TOKEN, CLAVE, SESION]) expect(sent).not.toContain(secret)
  expect(event.request).toEqual({ url: 'https://app.test/invitacion', headers: { 'User-Agent': 'x' } })
  expect(event.breadcrumbs[0].data).toEqual({ from: '/login', to: '/invitacion' })
})

it.each(['instrumentation-client.ts', 'sentry.server.config.ts', 'sentry.edge.config.ts'])('%s limpia errores y trazas', file => {
  const config = readFileSync(file, 'utf8')
  expect(config).toContain('beforeSend: scrubEvent')
  expect(config).toContain('beforeSendTransaction: scrubEvent')
})
