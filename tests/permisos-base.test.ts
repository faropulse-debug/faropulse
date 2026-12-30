// @vitest-environment node
// Permisos de la base con sesiones reales contra STG (S2-12, S2-13, S2-14, S2-15).
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { assertStagingEnvironment } from '../scripts/assert-stg'

const DEMO = 'bbbbbbbb-0000-0000-0000-000000000001'
const NORTE = 'f203a8fe-fc04-40d8-bc08-3c7571b4c008'
const TENANT_B = '0cec7c47-51b6-466d-833c-7194f6d9f1a5'
const ACTORS = ['OWNER', 'MANAGER', 'ENCARGADO', 'STAFF', 'B_OWNER', 'ANON'] as const
type Actor = typeof ACTORS[number]

const READS_PNL: readonly Actor[] = ['OWNER', 'MANAGER']
const WRITE_TABLES = [
  'financial_results', 'location_pos_config', 'product_prices', 'recipes', 'sales_documents',
  'sales_items', 'stock_movements', 'upload_events', 'uploads',
]

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('Permisos en la base · STG', () => {
  const clients = {} as Record<Actor, SupabaseClient>

  beforeAll(async () => {
    assertStagingEnvironment()
    if (existsSync('.env.stg-test-users')) process.loadEnvFile('.env.stg-test-users')
    await Promise.all(ACTORS.map(async actor => {
      const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false, storageKey: `qa-${actor}` },
      })
      if (actor !== 'ANON') {
        const { error } = await db.auth.signInWithPassword({
          email: process.env[`QA_${actor}_EMAIL`]!,
          password: process.env[`QA_${actor}_PASSWORD`]!,
        })
        if (error) throw new Error(`Sesión inválida para ${actor}: ${error.code}`)
      }
      clients[actor] = db
    }))
  }, 60_000)

  describe.each(ACTORS)('P&L de Demo Ituzaingó · %s', actor => {
    it('por función', async () => {
      const { data, error } = await clients[actor].rpc('get_financial_results', { p_location_id: DEMO })
      expect(error).toBeNull()
      expect(data.length > 0).toBe(READS_PNL.includes(actor))
    }, 15_000)

    it('por tabla', async () => {
      const { data, error } = await clients[actor].from('financial_results').select('id').eq('location_id', DEMO).limit(5)
      expect(error).toBeNull()
      expect(data!.length > 0).toBe(READS_PNL.includes(actor))
    }, 15_000)
  })

  // qa-owner es encargado en Norte: el rol que cuenta es el de cada local.
  it('P&L de Norte · qa-owner no lo recibe por función ni por tabla', async () => {
    const [fn, table] = await Promise.all([
      clients.OWNER.rpc('get_financial_results', { p_location_id: NORTE }),
      clients.OWNER.from('financial_results').select('id').eq('location_id', NORTE),
    ])
    expect([fn.error, table.error]).toEqual([null, null])
    expect([fn.data, table.data]).toEqual([[], []])
  }, 15_000)

  it.each<[Actor, string[]]>([
    ['OWNER', [DEMO, NORTE]],
    ['MANAGER', [DEMO]],
    ['ENCARGADO', [DEMO]],
    ['STAFF', [DEMO]],
    ['B_OWNER', [TENANT_B]],
    ['ANON', []],
  ])('locales visibles · %s', async (actor, expected) => {
    const { data, error } = await clients[actor].from('locations').select('id')
    expect(error).toBeNull()
    expect(data!.map(l => l.id).sort()).toEqual([...expected].sort())
  }, 15_000)

  describe.each(ACTORS)('objetos del servidor · %s', actor => {
    it('no lee daily_sales_summary', async () => {
      const { error } = await clients[actor].from('daily_sales_summary').select('*').limit(1)
      expect(error?.code).toBe('42501')
    }, 15_000)

    it('no lee ni escribe el registro de uso', async () => {
      const db = clients[actor]
      const results = await Promise.all([
        db.from('usage_events').select('id').limit(1),
        db.from('usage_weekly').select('semana').limit(1),
        db.from('usage_events').insert({ user_id: randomUUID(), event: 'ingreso' }),
        db.from('usage_events').delete().eq('id', -1),
      ])
      expect(results.map(r => r.error?.code)).toEqual(['42501', '42501', '42501', '42501'])
    }, 15_000)

    // Sin hashes ni filas: aunque se ejecutara, no escribe nada.
    it('no ejecuta commit_upload', async () => {
      const { error } = await clients[actor].rpc('commit_upload', {
        p_table: 'sales_documents', p_location_id: DEMO, p_hash_column: 'ticket_hash', p_hashes: [], p_rows: [],
      })
      expect(error?.code).toBe('42501')
    }, 15_000)
  })

  describe.each(ACTORS.filter(a => a !== 'ANON'))('perfil propio · %s', actor => {
    async function own() {
      const { data, error } = await clients[actor].from('profiles').select('*').single()
      if (error) throw new Error(`Perfil de ${actor}: ${error.code}`)
      return data
    }

    // Reescribe el nombre que ya tiene.
    it('edita su nombre', async () => {
      const { id, full_name } = await own()
      const { data, error } = await clients[actor].from('profiles').update({ full_name }).eq('id', id).select('full_name')
      expect(error).toBeNull()
      expect(data).toEqual([{ full_name }])
    }, 15_000)

    // Con los valores que ya tiene: aunque se permitiera, no cambia nada.
    it.each(['role', 'org_id', 'location_id', 'email', 'id'])('no edita %s', async column => {
      const profile = await own()
      const { error } = await clients[actor].from('profiles').update({ [column]: profile[column] }).eq('id', profile.id)
      expect(error?.code).toBe('42501')
    }, 15_000)
  })

  // Alta incompleta y baja de un id inexistente: aunque se permitieran, no tocan datos.
  describe.each(ACTORS)('escritura directa rechazada · %s', actor => {
    it.each(WRITE_TABLES)('alta en %s', async table => {
      const { error } = await clients[actor].from(table).insert({ id: randomUUID(), location_id: DEMO })
      expect(error?.code).toBe('42501')
    }, 15_000)

    it.runIf(actor !== 'ANON').each(WRITE_TABLES)('baja en %s', async table => {
      const { error } = await clients[actor].from(table).delete().eq('id', randomUUID())
      expect(error?.code).toBe('42501')
    }, 15_000)
  })
})
