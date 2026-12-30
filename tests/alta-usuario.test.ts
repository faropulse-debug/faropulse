// @vitest-environment node
// Alta de usuario contra STG (S2-4): el rol vive en memberships, uno por local.
// Crea un usuario de Auth propio y lo borra al terminar.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertStagingEnvironment } from '../scripts/assert-stg'

const DEMO_ORG = 'aaaaaaaa-0000-0000-0000-000000000001'
const DEMO = 'bbbbbbbb-0000-0000-0000-000000000001'
const NORTE = 'f203a8fe-fc04-40d8-bc08-3c7571b4c008'

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('S2-4 · alta de usuario · STG', () => {
  let db: SupabaseClient
  let userId: string

  beforeAll(async () => {
    assertStagingEnvironment()
    db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false },
    })
    const { data, error } = await db.auth.admin.createUser({
      email: `qa-alta-${randomUUID()}@faropulse.test`, password: randomUUID(), email_confirm: true,
    })
    if (error) throw error
    userId = data.user.id
  }, 30_000)

  afterAll(async () => {
    if (!userId) return
    await db.from('memberships').delete().eq('user_id', userId)
    await db.auth.admin.deleteUser(userId)
  }, 30_000)

  const provision = (location: string, role: string, name?: string) => db.rpc('provision_membership', {
    p_user_id: userId, p_org_id: DEMO_ORG, p_location_id: location, p_role: role, p_full_name: name,
  })
  const roles = async () => {
    const { data } = await db.from('memberships').select('location_id, role').eq('user_id', userId)
    return Object.fromEntries(data!.map(m => [m.location_id, m.role]))
  }

  it.each(['owner', 'manager', 'encargado', 'staff', 'super_admin'])('da de alta como %s', async role => {
    expect((await provision(DEMO, role)).error).toBeNull()
    expect(await roles()).toEqual({ [DEMO]: role })
  }, 15_000)

  it('guarda un rol por local, y en profiles solo el nombre', async () => {
    expect((await provision(DEMO, 'encargado', 'QA Alta')).error).toBeNull()
    expect((await provision(NORTE, 'staff')).error).toBeNull()
    expect(await roles()).toEqual({ [DEMO]: 'encargado', [NORTE]: 'staff' })
    const { data } = await db.from('profiles').select('full_name, role, org_id, location_id').eq('id', userId).single()
    expect(data).toEqual({ full_name: 'QA Alta', role: null, org_id: null, location_id: null })
  }, 15_000)

  it('rechaza un rol que no existe', async () => {
    expect((await provision(DEMO, 'jefe')).error?.code).toBe('23514')
  }, 15_000)
})
