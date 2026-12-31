// @vitest-environment node
// Administrador de plataforma contra STG (SF-6), con doble verificación real. Crea su
// propia cuenta, y al terminar la borra junto con las sesiones de soporte que abrió.
import { createHmac, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertStagingEnvironment } from '../scripts/assert-stg'

const DEMO_ORG = 'aaaaaaaa-0000-0000-0000-000000000001'
const DEMO = 'bbbbbbbb-0000-0000-0000-000000000001'
const REASON = 'Prueba automática de soporte'

function totp(secret: string): string {
  const bits = [...secret.replace(/=+$/, '')]
    .map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g)!.map(b => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const hash = createHmac('sha1', key).update(counter).digest()
  return String((hash.readUInt32BE(hash[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

const TENANT_B_ORG = '34c8a1d0-dd1a-4b41-bd87-00265a74b0a3'

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('SF-6 · administrador de plataforma · STG', () => {
  let svc: SupabaseClient, admin: SupabaseClient, tenantB: { org: string; location: string }
  const users = {} as Record<'OWNER' | 'MANAGER' | 'B_OWNER', SupabaseClient>
  let adminId: string

  const client = (key: string, name: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: `sf6-${name}` },
  })
  const start = (org: string, minutes = 30, reason = REASON) =>
    admin.rpc('platform_start_support', { p_org_id: org, p_reason: reason, p_minutes: minutes })
  /** [ventas por función, ventas por tabla, P&L por función, P&L por tabla] ¿devuelven algo? */
  const reads = async (db: SupabaseClient, location: string) => {
    const results = await Promise.all([
      db.rpc('get_ventas_mensuales', { p_location_id: location }),
      db.from('sales_documents').select('id').eq('location_id', location).limit(1),
      db.rpc('get_financial_results', { p_location_id: location }),
      db.from('financial_results').select('id').eq('location_id', location).limit(1),
    ])
    expect(results.map(r => r.error)).toEqual([null, null, null, null])
    return results.map(r => r.data!.length > 0)
  }
  const ALL = [true, true, true, true], NONE = [false, false, false, false]

  beforeAll(async () => {
    assertStagingEnvironment()
    if (existsSync('.env.stg-test-users')) process.loadEnvFile('.env.stg-test-users')
    tenantB = { org: TENANT_B_ORG, location: process.env.QA_TENANT_B_LOCATION_ID! }
    svc = client(process.env.SUPABASE_SERVICE_ROLE_KEY!, 'svc')
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    await Promise.all((['OWNER', 'MANAGER', 'B_OWNER'] as const).map(async who => {
      users[who] = client(anon, who)
      const { error } = await users[who].auth.signInWithPassword({
        email: process.env[`QA_${who}_EMAIL`]!, password: process.env[`QA_${who}_PASSWORD`]!,
      })
      if (error) throw error
    }))

    const email = `qa-plataforma-${randomUUID()}@faropulse.test`, password = randomUUID()
    const { data, error } = await svc.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    adminId = data.user.id
    const created = await svc.from('platform_admins').insert({ user_id: adminId })
    if (created.error) throw created.error
    admin = client(anon, 'admin')
    const signIn = await admin.auth.signInWithPassword({ email, password })
    if (signIn.error) throw signIn.error
  }, 30_000)

  afterAll(async () => {
    if (!adminId) return
    await svc.from('support_sessions').delete().eq('admin_id', adminId)
    await svc.auth.admin.deleteUser(adminId)
  }, 30_000)

  it('rechazar una lectura directa grande no agota el tiempo de la base', async () => {
    const started = Date.now()
    expect(await reads(users.B_OWNER, DEMO)).toEqual(NONE)
    expect(Date.now() - started).toBeLessThan(5_000)
  }, 15_000)

  it('sin doble verificación no ve ni hace nada', async () => {
    expect((await admin.rpc('is_platform_admin')).data).toBe(false)
    expect((await admin.rpc('platform_client_status')).error?.code).toBe('42501')
    expect((await start(DEMO_ORG)).error?.code).toBe('42501')
  }, 15_000)

  it('con doble verificación ve el estado de todos los clientes, sin sus números', async () => {
    const { data: factor, error } = await admin.auth.mfa.enroll({ factorType: 'totp' })
    if (error) throw error
    const verified = await admin.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) })
    if (verified.error) throw verified.error

    const { data } = await admin.rpc('platform_client_status')
    const { count } = await svc.from('locations').select('id', { count: 'exact', head: true })
    expect(data.filter((r: { location_id: string | null }) => r.location_id)).toHaveLength(count!)
    expect(Object.keys(data[0]).sort()).toEqual([
      'alta', 'cliente', 'configurado', 'errores_sesion_7d', 'local', 'location_id', 'org_id', 'plan',
      'sin_acceso_7d', 'ultima_carga', 'ultimo_uso', 'usuarios_activos',
    ])
    expect(await reads(admin, DEMO)).toEqual(NONE)
  }, 20_000)

  it.each([['motivo corto', 30, 'ver'], ['motivo en blanco', 30, '\t\n\u00a0 '.repeat(5)], ['motivo sin palabras', 30, '. - . - . - . -'], ['más de dos horas', 121, REASON], ['cero minutos', 0, REASON]])(
    'rechaza una sesión con %s', async (_, minutes, reason) => {
      expect((await start(DEMO_ORG, minutes, reason)).error?.code).toBe('23514')
      expect(await reads(admin, DEMO)).toEqual(NONE)
    }, 15_000)

  it('en modo soporte lee solo ese cliente, y no escribe', async () => {
    expect((await start(DEMO_ORG)).error).toBeNull()
    expect(await reads(admin, DEMO)).toEqual(ALL)
    expect((await admin.rpc('get_ventas_mensuales', { p_location_id: tenantB.location })).data).toEqual([])

    const { error } = await admin.from('location_business_config')
      .insert({ location_id: DEMO, key: 'inversion_ars', unit: 'ARS', value: 1 })
    expect(error?.code).toBe('42501')
    expect((await admin.rpc('user_has_write_role', { p_location_id: DEMO })).data).toBe(false)
  }, 20_000)

  it('el dueño ve la sesión con su motivo; el gerente y otro cliente, no', async () => {
    const seen = async (db: SupabaseClient) =>
      (await db.from('support_sessions').select('reason').eq('admin_id', adminId)).data
    expect(await seen(users.OWNER)).toEqual([{ reason: REASON }])
    expect(await seen(users.MANAGER)).toEqual([])
    expect(await seen(users.B_OWNER)).toEqual([])
  }, 15_000)

  it('abrir otro cliente cierra el anterior, y terminar corta el acceso', async () => {
    expect((await start(tenantB.org)).error).toBeNull()
    expect(await reads(admin, DEMO)).toEqual(NONE)
    expect((await admin.rpc('user_has_membership', { p_location_id: tenantB.location })).data).toBe(true)
    expect((await admin.rpc('platform_end_support')).error).toBeNull()
    expect((await admin.rpc('user_has_membership', { p_location_id: tenantB.location })).data).toBe(false)
  }, 20_000)

  it('una sesión vencida o una cuenta desactivada no dan acceso', async () => {
    const { data } = await start(DEMO_ORG)
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
    await svc.from('support_sessions').update({ started_at: ago(60), expires_at: ago(1) }).eq('id', data.id)
    expect(await reads(admin, DEMO)).toEqual(NONE)

    await start(DEMO_ORG)
    expect(await reads(admin, DEMO)).toEqual(ALL)
    await svc.from('platform_admins').update({ is_active: false }).eq('user_id', adminId)
    expect(await reads(admin, DEMO)).toEqual(NONE)
    await svc.from('platform_admins').update({ is_active: true }).eq('user_id', adminId)
    await admin.rpc('platform_end_support')
  }, 30_000)

  it('la cuenta es aparte: no puede tener locales, ni ser la de un usuario', async () => {
    const membership = await svc.rpc('provision_membership', {
      p_user_id: adminId, p_org_id: DEMO_ORG, p_location_id: DEMO, p_role: 'owner',
    })
    expect(membership.error?.code).toBe('23514')
    const { data: { user } } = await users.OWNER.auth.getUser()
    expect((await svc.from('platform_admins').insert({ user_id: user!.id })).error?.code).toBe('23514')
  }, 15_000)

  it('nadie más usa estas funciones ni escribe estas tablas', async () => {
    for (const db of [users.OWNER, users.MANAGER, client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, 'anon')]) {
      const results = await Promise.all([
        db.rpc('platform_client_status'),
        db.rpc('platform_start_support', { p_org_id: DEMO_ORG, p_reason: REASON }),
        db.from('platform_admins').select('user_id'),
        db.from('support_sessions').insert({ org_id: DEMO_ORG, reason: REASON, expires_at: new Date().toISOString() }),
      ])
      expect(results.map(r => r.error?.code)).toEqual(['42501', '42501', '42501', '42501'])
    }
    const direct = await admin.from('support_sessions').update({ ended_at: null }).eq('admin_id', adminId)
    expect(direct.error?.code).toBe('42501')
  }, 20_000)
})
