import fs from 'node:fs'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { trackFirstNumber, trackLogin, trackUsage } from '@/lib/usage'
import { LOCATION_EVENTS, MAX_ERROR_AGE_MS, MAX_FIRST_NUMBER_MS, USAGE_EVENTS } from '@/lib/usage-events'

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

  it('solo un error de sesión puede traer su fecha, y dentro del límite', async () => {
    const at = Date.now() - 60_000
    const error = { event: 'error_sesion', detail: 'sesion', location_id: 'l1' }
    await post({ ...error, at })
    await post({ ...error, at: Date.now() - MAX_ERROR_AGE_MS - 1000 })
    await post({ ...error, at: Date.now() + 60_000 })
    await post({ ...error, at: 'ayer' })
    await post({ event: 'ingreso', at })
    expect(insert.mock.calls.map(([row]) => row.created_at)).toEqual([new Date(at).toISOString(), undefined, undefined, undefined, undefined])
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
    localStorage.clear()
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
    trackLogin('u1')
    vi.advanceTimersByTime(4200)
    trackFirstNumber('l1')
    trackFirstNumber('l1')
    expect(sent()).toEqual([{ event: 'ingreso' }, { event: 'primer_numero', location_id: 'l1', ms: 4200 }])
  })

  it('descarta la medición si pasó más del tope', () => {
    vi.useFakeTimers()
    trackLogin('u1')
    vi.advanceTimersByTime(MAX_FIRST_NUMBER_MS + 1)
    trackFirstNumber('l1')
    expect(sent()).toEqual([{ event: 'ingreso' }])
  })

  /** Un error que el servidor contestó con ese estado. */
  const failWith = async (status: number, event: 'error_sesion' | 'pestana' = 'error_sesion') => {
    fetchMock.mockResolvedValue(new Response(null, { status }))
    trackUsage(event, { locationId: 'l1', detail: 'sesion' })
    await new Promise(resolve => setTimeout(resolve))
    fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 204 }))
  }

  it('el error con la sesión vencida espera al próximo ingreso y sale una sola vez, con su fecha', async () => {
    trackLogin('u1')
    const before = Date.now()
    await failWith(401)
    trackLogin('u1')
    expect(sent()).toEqual([{ event: 'ingreso' }, { event: 'error_sesion', location_id: 'l1', detail: 'sesion', at: expect.any(Number) }])
    expect(sent()[1].at).toBeGreaterThanOrEqual(before)
    fetchMock.mockClear()
    trackLogin('u1')
    expect(sent()).toEqual([{ event: 'ingreso' }])
  })

  it('si el reenvío también falla, sigue guardado con su fecha', async () => {
    trackLogin('u1')
    await failWith(401)
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }))
    trackLogin('u1')
    const { at } = sent()[1]
    await new Promise(resolve => setTimeout(resolve))
    fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 204 }))
    trackLogin('u1')
    expect(sent()[1]).toEqual({ event: 'error_sesion', location_id: 'l1', detail: 'sesion', at })
  })

  it('no se le atribuye a otra persona que entra en el mismo navegador', async () => {
    trackLogin('u1')
    await failWith(401)
    trackLogin('u2')
    expect(sent()).toEqual([{ event: 'ingreso' }])
    fetchMock.mockClear()
    trackLogin('u1')
    expect(sent().map(e => e.event)).toEqual(['ingreso', 'error_sesion'])
  })

  it('no guarda lo que el servidor sí registró, ni otros eventos', async () => {
    trackLogin('u1')
    await failWith(204)
    await failWith(401, 'pestana')
    trackLogin('u1')
    expect(sent()).toEqual([{ event: 'ingreso' }])
  })

  it('un guardado roto no molesta al ingreso', () => {
    localStorage.setItem('faro_usage_pending', '{')
    expect(() => trackLogin('u1')).not.toThrow()
    expect(sent()).toEqual([{ event: 'ingreso' }])
  })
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
