// Una venta sin organización o sin local da error, contra STG. No guarda nada: cada intento falla.
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'

const ORG = 'aaaaaaaa-0000-0000-0000-000000000001', LOCAL = 'bbbbbbbb-0000-0000-0000-000000000001'

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('venta sin local · STG', () => {
  it.each(['sales_documents', 'sales_items'])('%s no la acepta ni la asigna a nadie', async table => {
    const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
    const external_id = `qa-sin-local-${randomUUID()}`
    for (const [missing, row] of [['location_id', { org_id: ORG }], ['org_id', { location_id: LOCAL }]] as const) {
      const { error } = await svc.from(table).insert({ external_id, ...row })
      expect(error?.code).toBe('23502')
      expect(error?.message).toContain(missing)
    }
    const { count } = await svc.from(table).select('id', { count: 'exact', head: true }).eq('external_id', external_id)
    expect(count).toBe(0)
  })
})
