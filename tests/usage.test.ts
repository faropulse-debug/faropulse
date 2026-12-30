import fs from 'node:fs'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasFigure, trackFirstNumber, trackLogin, trackUsage } from '@/lib/usage'
import { LOCATION_EVENTS, MAX_FIRST_NUMBER_MS, USAGE_EVENTS } from '@/lib/usage-events'

const SQL = fs.readFileSync('supabase/migrations/20261231000001_s2_16_registro_uso.sql', 'utf8')

const requireUser = vi.fn()
const insert = vi.fn()
let memberships: { data: { role: string; location_id: string }[] | null; error: { message: string } | null }
vi.mock('@/lib/api-auth', () => ({ requireUser: (req: unknown) => requireUser(req) }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (table: string) => table === 'usage_events'
      ? { insert }
      : { select: () => ({ eq: () => ({ eq: async () => memberships }) }) },
  }),
}));

import { POST } from '@/app/api/usage/route'

const post = (body: unknown) => POST(new NextRequest('http://localhost/api/usage', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
}))
const LOCALES = [{ role: 'owner', location_id: 'l1' }, { role: 'encargado', location_id: 'l2' }]

describe('S2-16 · POST /api/usage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    requireUser.mockResolvedValue({ userId: 'u1' })
    insert.mockResolvedValue({ error: null })
    memberships = { data: LOCALES, error: null }
  })

  it('usuario, rol y local salen del servidor aunque el navegador mande otros', async () => {
    const res = await post({
      event: 'pestana', detail: 'operacion', location_id: 'l2', ms: 5,
      user_id: 'otro', role: 'super_admin', created_at: '2020-01-01', monto: 888888,
    })
    expect(res.status).toBe(204)
    expect(insert).toHaveBeenCalledExactlyOnceWith({
      user_id: 'u1', role: 'encargado', location_id: 'l2', event: 'pestana', detail: 'operacion', ms: null,
    })
  })

  it('con un solo local, el ingreso queda en ese local; con varios, sin local', async () => {
    await post({ event: 'ingreso' })
    memberships.data = [LOCALES[0]]
    await post({ event: 'ingreso' })
    expect(insert.mock.calls.map(([row]) => [row.role, row.location_id])).toEqual([[null, null], ['owner', 'l1']])
  })

  it.each([
    ['sin sesión', { event: 'ingreso' }, 401],
    ['evento desconocido', { event: 'venta' }, 400],
    ['propiedad heredada', { event: 'constructor' }, 400],
    ['detalle fuera de la lista', { event: 'pestana', location_id: 'l1', detail: '$ 1.000' }, 400],
    ['duración que no es entera', { event: 'primer_numero', location_id: 'l1', ms: 1.5 }, 400],
    ['duración fuera de rango', { event: 'primer_numero', location_id: 'l1', ms: MAX_FIRST_NUMBER_MS + 1 }, 400],
    ['duración null', { event: 'primer_numero', location_id: 'l1', ms: null }, 400],
    ['duración ausente', { event: 'primer_numero', location_id: 'l1' }, 400],
    ['local ajeno', { event: 'local_elegido', location_id: 'ajeno' }, 403],
    ['body roto', '{', 400],
    ['body null', 'null', 400],
  ])('no escribe: %s', async (name, body, status) => {
    if (name === 'sin sesión') requireUser.mockResolvedValue(new Response(null, { status: 401 }))
    expect((await post(body)).status).toBe(status)
    expect(insert).not.toHaveBeenCalled()
  })

  it.each(['lectura', 'escritura'])('si falla la %s responde 503 sin romper', async step => {
    if (step === 'lectura') memberships = { data: null, error: { message: 'caída' } }
    else insert.mockResolvedValue({ error: { message: 'caída' } })
    expect((await post({ event: 'ingreso' })).status).toBe(503)
  })
})

describe('S2-16 · navegador', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    sessionStorage.clear()
    fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
  const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))

  it.each([
    ['la red falla', () => fetchMock.mockRejectedValue(new TypeError('red'))],
    ['fetch tira', () => fetchMock.mockImplementation(() => { throw new Error('bloqueado') })],
    ['el servidor da 503', () => fetchMock.mockResolvedValue(new Response(null, { status: 503 }))],
  ])('no molesta a la app si %s', async (_, arrange) => {
    arrange()
    expect(() => trackUsage('ingreso')).not.toThrow()
    await Promise.resolve()
  })

  it('mide del ingreso al primer número una sola vez', () => {
    vi.useFakeTimers()
    trackFirstNumber('l1') // sesión ya abierta: no hay ingreso que medir
    trackLogin()
    vi.advanceTimersByTime(4200)
    trackFirstNumber('l1')
    trackFirstNumber('l1')
    expect(sent()).toEqual([{ event: 'ingreso' }, { event: 'primer_numero', location_id: 'l1', ms: 4200 }])
  })

  it('descarta la medición si pasó más del tope', () => {
    vi.useFakeTimers()
    trackLogin()
    vi.advanceTimersByTime(MAX_FIRST_NUMBER_MS + 1)
    trackFirstNumber('l1')
    expect(sent()).toEqual([{ event: 'ingreso' }])
  })

  it.each([['$ 1.234', true], ['$-5', true], ['12 %', true], ['12.345 comensales', true],
    ['Diciembre 2026', false], ['Últimos 12 meses', false], ['cargando…', false], [undefined, false]])(
    'hasFigure(%s) = %s', (text, expected) => expect(hasFigure(text)).toBe(expected))
})

describe('S2-16 · la base y la app admiten lo mismo', () => {
  it.each(Object.entries(USAGE_EVENTS))('%s', (event, details) => {
    const rule = SQL.match(new RegExp(`WHEN '${event}'\\s+THEN([\\s\\S]*?)(?=WHEN|ELSE)`))![1]
    const list = rule.match(/detail IN \(([^)]*)\)/)?.[1] ?? ''
    expect([...list.matchAll(/'(\w+)'/g)].map(m => m[1])).toEqual([...details])
    expect(rule.includes('location_id IS NOT NULL')).toBe(LOCATION_EVENTS.includes(event as never))
  })
  it('tope de duración', () => expect(SQL).toContain(`BETWEEN 0 AND ${MAX_FIRST_NUMBER_MS}`))
})
