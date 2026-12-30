// @vitest-environment node
// La base rechaza un org_id que no es el del local (M-03). Contra STG, con service_role:
// es el rol con el que escribe la app. Ninguna fila llega a guardarse.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { assertStagingEnvironment } from '../scripts/assert-stg'

const DEMO = 'bbbbbbbb-0000-0000-0000-000000000001'
const DEMO_ORG = 'aaaaaaaa-0000-0000-0000-000000000001'
const TENANT_B_ORG = '34c8a1d0-dd1a-4b41-bd87-00265a74b0a3'
const TABLES = [
  'financial_results', 'memberships', 'product_prices', 'profiles', 'recipes',
  'sales_documents', 'sales_items', 'stock_movements', 'upload_events', 'uploads',
]

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('org_id según el local · STG', () => {
  let db: SupabaseClient

  beforeAll(() => {
    assertStagingEnvironment()
    db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false },
    })
  })

  it.each(TABLES)('%s rechaza el org de otro tenant', async table => {
    const { error } = await db.from(table).insert({ id: randomUUID(), org_id: TENANT_B_ORG, location_id: DEMO })
    expect(error?.message).toBe(`${table}: org_id no corresponde al location_id`)
    expect(error?.code).toBe('23514')
  }, 15_000)

  // Control positivo: con el org correcto el candado la deja pasar y la frena otra
  // regla (le faltan columnas obligatorias).
  it.each(['financial_results', 'sales_items'])('%s acepta el org del local', async table => {
    const { error } = await db.from(table).insert({ id: randomUUID(), org_id: DEMO_ORG, location_id: DEMO })
    expect(error?.code).toBe('23502')
  }, 15_000)
})
