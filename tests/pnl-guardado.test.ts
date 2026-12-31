// @vitest-environment node
// RB-2 · Guardar el P&L: o queda todo, con quién lo cargó, o no cambia nada.
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { assertStagingEnvironment } from '../scripts/assert-stg'
import type { PnLInputs } from '@/lib/pnl/formulas'
import { pnlRows } from '@/lib/pnl/rows'

const rpc = vi.fn()
vi.mock('@supabase/supabase-js', async original => {
  const real = await original<typeof import('@supabase/supabase-js')>()
  return { ...real, createClient: (...args: Parameters<typeof real.createClient>) => args[0] === 'https://test.supabase.co' ? { rpc } : real.createClient(...args) }
})
vi.mock('@/lib/api-auth', () => ({ requireMembership: vi.fn(async () => ({ userId: 'quien-carga' })) }))
import { POST } from '@/app/api/pnl/route'

const INPUTS: PnLInputs = {
  ventas_salon: 100, ventas_dely: 100, tickets_salon: 100, tickets_takeaway: 100, tickets_dely: 100,
  proteinas: 100, lacteos_fiambres: 100, almacen: 100, postres_cafe: 100, pastas_empanadas: 100,
  verduras: 100, bollos: 100, porcion_muzza: 100, descartable: 100, bebidas: 100, quilmes: 100,
  limpieza: 100, sueldos_cargas: 100, liq_final: 100, alquiler: 100, servicios: 100, honorarios: 100,
  gastos_varios: 100, mantenimiento: 100, impuestos: 100, tarjetas: 100, app_dely: 100, gs_bancarios: 100,
  regalias_pct: 100,
}

describe('POST /api/pnl', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rpc.mockReset()
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

  const post = (body: unknown) => POST(new NextRequest('http://localhost/api/pnl?location_id=loc-a', { method: 'POST', body: JSON.stringify(body) }))

  it('guarda todo en una sola llamada, con el local autorizado y quién lo carga', async () => {
    rpc.mockResolvedValue({ data: 33, error: null })
    const res = await post({ periodo: '2026-11', inputs: INPUTS, org_id: 'otra-org' })
    expect(await res.json()).toEqual({ success: true, rowsInserted: 33, periodo: '2026-11' })
    expect(rpc).toHaveBeenCalledExactlyOnceWith('save_pnl', {
      p_location_id: 'loc-a', p_periodo: '2026-11', p_rows: pnlRows(INPUTS), p_actor: 'quien-carga',
    })
  })

  it('si falla, lo dice y no da el guardado por hecho', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'detalle interno' } })
    const res = await post({ periodo: '2026-11', inputs: INPUTS })
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('No se pudo guardar el P&L. Lo que estaba cargado no cambió.')
  })

  it.each([[{ inputs: INPUTS }], [{ periodo: '2026-11' }], [{ periodo: '11/2026', inputs: INPUTS }]])(
    'no guarda un pedido incompleto o con el mes mal escrito', async body => {
      expect((await post(body)).status).toBe(400)
      expect(rpc).not.toHaveBeenCalled()
    })
})

// Ningún caso llega a guardar: upload_events no admite borrar lo que se escribe.
describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('save_pnl · STG', () => {
  const NORTE = 'f203a8fe-fc04-40d8-bc08-3c7571b4c008'
  const MES = '2099-01'
  let db: SupabaseClient, location: string, mes: string

  const saved = async () => (await db.from('financial_results').select('concepto, monto')
    .eq('location_id', location).eq('periodo', mes).order('concepto')).data
  const save = (over: Record<string, unknown> = {}) => db.rpc('save_pnl', {
    p_location_id: location, p_periodo: mes, p_rows: pnlRows(INPUTS), p_actor: randomUUID(), ...over,
  })

  beforeAll(async () => {
    assertStagingEnvironment()
    db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
    const { data } = await db.from('financial_results').select('location_id, periodo').order('periodo').limit(1).single()
    location = data!.location_id
    mes = data!.periodo
  }, 30_000)

  // El registro es lo último que se escribe: si falla ahí, tiene que volver todo lo anterior.
  it.each([
    ['no se puede registrar quién lo cargó', {}, '23503'],
    ['falta quién lo carga', { p_actor: null }, '22004'],
    ['una fila no tiene monto', { p_rows: [...pnlRows(INPUTS), { categoria: 'VENTAS', concepto: 'QA', monto: null }] }, '23502'],
    ['no hay filas', { p_rows: [] }, 'P0002'],
  ])('si %s, el mes queda como estaba', async (_, over, code) => {
    const before = await saved()
    expect(before!.length).toBeGreaterThan(0)
    expect((await save(over)).error?.code).toBe(code)
    expect(await saved()).toEqual(before)
  }, 15_000)

  it('un local que no existe no guarda nada', async () => {
    expect((await save({ p_location_id: randomUUID() })).error?.code).toBe('P0002')
  }, 15_000)

  it('solo la usa el servidor', async () => {
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } })
    const args = { p_location_id: NORTE, p_periodo: MES, p_rows: [], p_actor: null }
    expect((await anon.rpc('save_pnl', args)).error?.code).toBe('42501')
    const { error } = await anon.auth.signInWithPassword({ email: process.env.QA_OWNER_EMAIL!, password: process.env.QA_OWNER_PASSWORD! })
    expect(error).toBeNull()
    expect((await anon.rpc('save_pnl', args)).error?.code).toBe('42501')
  }, 15_000)
})
