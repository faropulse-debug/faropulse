import fs from 'node:fs'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firstNumberTimer, getUsageUser, setUsageUser, trackLogin, trackSessionError } from '@/lib/usage'
import { LOCATION_EVENTS, MAX_ERROR_AGE_MS, MAX_FIRST_NUMBER_MS, USAGE_EVENTS } from '@/lib/usage-events'

const SQL = fs.readFileSync('supabase/migrations/20261231000001_s2_16_registro_uso.sql', 'utf8')

const requireUser = vi.fn()
const insert = vi.fn()
const alreadySaved = vi.fn()
let memberships: { data: { role: string; location_id: string }[] | null; error: { message: string } | null }
vi.mock('@/lib/api-auth', () => ({ requireUser: (req: unknown) => requireUser(req) }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (table: string) => table === 'usage_events'
      ? { insert, select: () => ({ match: (row: unknown) => ({ limit: async () => ({ data: alreadySaved(row), error: null }) }) }) }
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
    alreadySaved.mockReturnValue([])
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

  it('no registra a nombre de quien está ahora un error que ocurrió con otra persona', async () => {
    const error = { event: 'error_sesion', detail: 'sesion', at: Date.now() - 1000 }
    expect((await post({ ...error, user: 'otro' })).status).toBe(409)
    expect(insert).not.toHaveBeenCalled()
    expect((await post({ ...error, user: 'u1' })).status).toBe(204)
    expect(insert.mock.calls[0][0].user_id).toBe('u1')
  })

  it('un error reenviado que ya estaba registrado no entra dos veces', async () => {
    const at = Date.now() - 60_000
    alreadySaved.mockReturnValue([{ id: 1 }])
    expect((await post({ event: 'error_sesion', detail: 'sesion', at })).status).toBe(204)
    expect(alreadySaved).toHaveBeenCalledWith({ user_id: 'u1', event: 'error_sesion', created_at: new Date(at).toISOString() })
    expect(insert).not.toHaveBeenCalled()
  })

  it.each([
    ['sin sesión', { event: 'ingreso' }, 401],
    ['evento desconocido', { event: 'venta' }, 400],
    ['propiedad heredada', { event: 'constructor' }, 400],
    ['detalle fuera de la lista', { event: 'pestana', location_id: 'l1', detail: '$ 1.000' }, 400],
    ['duración que no es entera', { event: 'primer_numero', location_id: 'l1', ms: 1.5 }, 400],
    ['duración fuera de rango', { event: 'primer_numero', location_id: 'l1', ms: MAX_FIRST_NUMBER_MS + 1 }, 400],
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
  const answered = () => new Promise(resolve => setTimeout(resolve))

  it.each([
    ['la red falla', () => fetchMock.mockRejectedValue(new TypeError('red'))],
    ['fetch tira', () => fetchMock.mockImplementation(() => { throw new Error('bloqueado') })],
    ['el servidor da 503', () => fetchMock.mockResolvedValue(new Response(null, { status: 503 }))],
  ])('no molesta a la app si %s', async (_, arrange) => {
    arrange()
    expect(() => { trackLogin('u1'); trackSessionError('sesion', getUsageUser()) }).not.toThrow()
    await answered()
  })

  it('mide del ingreso al primer número una sola vez', () => {
    vi.useFakeTimers()
    firstNumberTimer('l1')() // sesión ya abierta: no hay ingreso que medir
    trackLogin('u1')
    vi.advanceTimersByTime(4200)
    firstNumberTimer('l1')()
    firstNumberTimer('l1')()
    expect(sent()).toEqual([{ event: 'ingreso' }, { event: 'primer_numero', location_id: 'l1', ms: 4200 }])
  })

  it('descarta la medición si pasaron más de 30 minutos', () => {
    vi.useFakeTimers()
    trackLogin('u1')
    vi.advanceTimersByTime(30 * 60_000 + 1)
    firstNumberTimer('l1')()
    expect(sent()).toEqual([{ event: 'ingreso' }])
  })

  /** Un error que el servidor contestó con ese estado, o que quedó sin respuesta. */
  const failWith = async (status: number | null) => {
    fetchMock.mockImplementation(() => status === null ? new Promise(() => {}) : Promise.resolve(new Response(null, { status })))
    trackSessionError('sesion', getUsageUser(), 'l1')
    await answered()
    fetchMock.mockReset().mockImplementation(async () => new Response(null, { status: 204 }))
  }
  const ERROR = { event: 'error_sesion', user: 'u1', location_id: 'l1', detail: 'sesion', at: expect.any(Number) }

  it.each([['con la sesión vencida', 401], ['si el servidor falla', 503], ['si la página se cierra antes de la respuesta', null]])(
    '%s, el error sale en el próximo ingreso, una sola vez y con su fecha', async (_, status) => {
      setUsageUser('u1')
      const before = Date.now()
      await failWith(status)
      const after = Date.now()
      trackLogin('u1')
      expect(sent()).toEqual([{ event: 'ingreso' }, ERROR])
      expect(sent()[1].at).toBeGreaterThanOrEqual(before)
      expect(sent()[1].at).toBeLessThanOrEqual(after)
      await answered()
      fetchMock.mockClear()
      trackLogin('u1')
      expect(sent()).toEqual([{ event: 'ingreso' }])
    })

  it('si el reenvío también falla, sigue guardado con su fecha', async () => {
    setUsageUser('u1')
    await failWith(401)
    fetchMock.mockImplementation(async () => new Response(null, { status: 503 }))
    trackLogin('u1')
    const { at } = sent()[1]
    await answered()
    fetchMock.mockClear()
    trackLogin('u1')
    expect(sent()[1]).toEqual({ ...ERROR, at })
  })

  it('no se le atribuye a otra persona que entra en el mismo navegador', async () => {
    setUsageUser('u1')
    await failWith(401)
    trackLogin('u2')
    expect(sent()).toEqual([{ event: 'ingreso' }])
    fetchMock.mockClear()
    trackLogin('u1')
    expect(sent()).toEqual([{ event: 'ingreso' }, ERROR])
  })

  it('un error de una consulta de A que falla con B adentro queda para A', async () => {
    trackLogin('u1')
    const user = getUsageUser()
    trackLogin('u2')
    fetchMock.mockImplementation(async () => new Response(null, { status: 409 }))
    trackSessionError('locales', user)
    await answered()
    fetchMock.mockReset().mockImplementation(async () => new Response(null, { status: 204 }))
    trackLogin('u2')
    expect(sent()).toEqual([{ event: 'ingreso' }])
    trackLogin('u1')
    expect(sent().at(-1)).toEqual({ event: 'error_sesion', user: 'u1', detail: 'locales', at: expect.any(Number) })
  })

  it('una respuesta pedida en el ingreso anterior no consume la medición del nuevo', () => {
    vi.useFakeTimers()
    trackLogin('u1')
    const old = firstNumberTimer('l1')
    vi.advanceTimersByTime(5000)
    trackLogin('u1')
    const current = firstNumberTimer('l2')
    old()
    vi.advanceTimersByTime(700)
    current()
    expect(sent().filter(e => e.event === 'primer_numero')).toEqual([{ event: 'primer_numero', location_id: 'l2', ms: 700 }])
  })

  it('después de cerrar sesión no hay a quién atribuirlo', () => {
    setUsageUser('u1')
    setUsageUser(null)
    trackSessionError('sesion', getUsageUser())
    expect(sent()).toEqual([])
  })

  it.each([204, 400, 403])('no lo guarda si el servidor contestó %s', async status => {
    setUsageUser('u1')
    await failWith(status)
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
