// @vitest-environment node
// Contra STG, solo lectura: un período sin ventas da 0 pedidos.
import { createClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { assertStagingEnvironment } from '../scripts/assert-stg'

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('período sin ventas · STG', () => {
  const demo = 'bbbbbbbb-0000-0000-0000-000000000001'
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://x', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'x', { auth: { persistSession: false, autoRefreshToken: false } })
  const periodo = async (p_desde: string, p_hasta: string) => {
    const { data, error } = await db.rpc('get_ventas_periodo', { p_location_id: demo, p_desde, p_hasta })
    if (error) throw error
    return data[0]
  }
  beforeAll(async () => {
    assertStagingEnvironment()
    const { error } = await db.auth.signInWithPassword({ email: process.env.QA_OWNER_EMAIL!, password: process.env.QA_OWNER_PASSWORD! })
    if (error) throw error
  }, 30_000)

  it('antes de la primera venta, 0 pedidos y no 1', async () => {
    expect(await periodo('2001-01-01', '2001-01-31')).toMatchObject({ ventas: 0, pedidos: 0, comensales: 0 })
  })

  it('un mes con ventas cuenta lo mismo que el total mensual', async () => {
    const { data, error } = await db.rpc('get_ventas_mensuales', { p_location_id: demo })
    if (error) throw error
    const { mes, ventas, tickets } = data[0], [y, m] = mes.split('-').map(Number)
    const row = await periodo(`${mes}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10))
    expect([row.ventas, row.pedidos]).toEqual([ventas, tickets])
  })
})
