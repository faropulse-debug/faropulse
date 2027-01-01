// @vitest-environment node
// SF-17 contra STG: el enlace para elegir otra clave. Todo lo que crea se borra.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { POST as cambiarClave } from '../app/api/clave/cambiar/route'
import { POST as verEnlace } from '../app/api/clave/route'
import { assertStagingEnvironment } from '../scripts/assert-stg'
import { totp } from './helpers/totp'

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('SF-17 · enlace para la clave · STG', () => {
  const marca = randomUUID(), CLAVE = `Clave-${randomUUID()}`
  const correo = (quien: string) => `qa-clave-${quien}-${marca}@faropulse.test`
  const QUIENES = ['duena', 'eva', 'vecino', 'admin'] as const
  type Quien = typeof QUIENES[number]
  const ids = {} as Record<Quien, string>, db = {} as Record<Quien, SupabaseClient>
  let svc: SupabaseClient, org: string, centro: string

  const client = (key: string, name: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: `sf17-${name}` },
  })
  const must = <T,>({ data, error }: { data: T | null; error: { message: string } | null }) => { if (error) throw new Error(error.message); return data as T }
  const pedir = (ruta: (req: NextRequest) => Promise<Response>, body: object) => ruta(new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) }) as NextRequest)
  const cambiar = (token: string, email: string, password: string) => pedir(cambiarClave, { token, correo: email, password })
  const ver = async (token: string) => (await pedir(verEnlace, { token })).json()
  const generar = async (email = correo('eva')) => (must(await db.admin.rpc('platform_create_password_link', { p_email: email })) as { token: string; nombre: string; locales: string })
  const entra = async (email: string, password: string) => {
    const c = client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, randomUUID())
    return (await c.auth.signInWithPassword({ email, password })).error === null ? c : null
  }

  beforeAll(async () => {
    assertStagingEnvironment()
    svc = client(process.env.SUPABASE_SERVICE_ROLE_KEY!, 'svc')
    org = must(await svc.from('organizations').insert({ name: `Clave ${marca}` }).select('id'))[0].id
    centro = must(await svc.from('locations').insert({ org_id: org, name: 'Centro' }).select('id'))[0].id
    for (const quien of QUIENES) {
      const { data, error } = await svc.auth.admin.createUser({ email: correo(quien), password: CLAVE, email_confirm: true })
      if (error) throw error
      ids[quien] = data.user.id
      must(await svc.from('profiles').update({ full_name: quien }).eq('id', ids[quien]))
    }
    must(await svc.from('platform_admins').insert({ user_id: ids.admin }))
    must(await svc.from('memberships').insert([['duena', 'owner'], ['eva', 'staff'], ['vecino', 'staff']].map(([q, role]) => ({ user_id: ids[q as Quien], org_id: org, location_id: centro, role, is_active: true }))))
    for (const quien of QUIENES) {
      db[quien] = client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, quien)
      const { error } = await db[quien].auth.signInWithPassword({ email: correo(quien), password: CLAVE })
      if (error) throw error
    }
    // Todavía sin la doble verificación.
    expect((await db.admin.rpc('platform_create_password_link', { p_email: correo('eva') })).error?.code).toBe('42501')
    const factor = must(await db.admin.auth.mfa.enroll({ factorType: 'totp' }))
    if (factor.type !== 'totp') throw new Error('factor')
    must(await db.admin.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }))
  }, 60_000)

  afterAll(async () => {
    await svc.from('password_links').delete().in('user_id', Object.values(ids))
    for (const t of ['memberships', 'locations']) await svc.from(t).delete().eq('org_id', org)
    for (let i = 0; i < 4 && (await svc.from('organizations').delete().eq('id', org)).error; i++);
    await svc.from('platform_admins').delete().eq('user_id', ids.admin)
    for (const id of Object.values(ids)) await svc.auth.admin.deleteUser(id)
    expect((await svc.from('organizations').select('id').eq('id', org)).data).toEqual([])
    expect((await svc.from('profiles').select('id').in('id', Object.values(ids))).data).toEqual([])
  }, 60_000)

  it('solo lo genera el administrador, y solo para cuentas que no administran', async () => {
    const intentos = await Promise.all([
      db.duena.rpc('platform_create_password_link', { p_email: correo('eva') }), db.duena.rpc('platform_password_links'),
      db.duena.from('password_links').select('id'), db.duena.rpc('end_user_sessions', { p_user_id: ids.eva }),
      db.duena.rpc('use_password_link', { p_token: 'a'.repeat(64) }), db.duena.rpc('release_password_link', { p_token: 'a'.repeat(64) }),
      db.duena.rpc('password_link_info', { p_token: 'a'.repeat(64) }),
      client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, 'anon').rpc('platform_create_password_link', { p_email: correo('eva') }),
    ])
    expect(intentos.map(i => i.error?.code)).toEqual(Array(intentos.length).fill('42501'))
    expect((await db.admin.rpc('platform_create_password_link', { p_email: correo('admin') })).error?.message).toContain('cuenta de administración')
    expect((await db.admin.rpc('platform_create_password_link', { p_email: correo('nadie') })).error?.message).toContain('No hay una cuenta con ese correo.')
  }, 30_000)

  it('cambia la clave de la cuenta del enlace, cierra sus sesiones y no toca a nadie más', async () => {
    const { token, nombre, locales } = await generar(correo('eva').toUpperCase())
    expect([nombre, locales]).toEqual(['eva', `Clave ${marca}: Centro`])
    expect(await ver(token)).toEqual({ estado: 'vigente' })
    // Mirarlo, equivocarse de correo o elegir una clave corta no lo gasta.
    expect((await cambiar(token, correo('vecino'), 'clave-nueva-1')).status).toBe(403)
    expect((await cambiar(token, correo('eva'), 'corta')).status).toBe(400)
    expect((await db.eva.rpc('user_has_membership', { p_location_id: centro })).data).toBe(true)

    expect((await cambiar(token, ` ${correo('eva').toUpperCase()} `, 'clave-nueva-1')).status).toBe(200)
    expect((await db.eva.from('memberships').select('id')).error).not.toBeNull()
    expect((await db.eva.auth.refreshSession()).error).not.toBeNull()
    expect(await entra(correo('eva'), CLAVE)).toBeNull()
    expect(await entra(correo('eva'), 'clave-nueva-1')).not.toBeNull()
    for (const quien of ['duena', 'vecino'] as const) {
      expect((await db[quien].rpc('user_has_membership', { p_location_id: centro })).data).toBe(true)
      expect(await entra(correo(quien), CLAVE)).not.toBeNull()
    }
    expect(await ver(token)).toEqual({ estado: 'usada' })
    expect((await (await cambiar(token, correo('eva'), 'clave-nueva-2')).json()).error).toContain('ya no sirve')
  }, 30_000)

  it('sirve una sola vez aunque se use dos veces juntas', async () => {
    const { token } = await generar()
    const juntas = await Promise.all(['clave-juntas-1', 'clave-juntas-2'].map(c => cambiar(token, correo('eva'), c)))
    expect(juntas.map(r => r.status).sort()).toEqual([200, 410])
  }, 30_000)

  it('un enlace nuevo anula al anterior, y uno vencido no sirve', async () => {
    const viejo = await generar(), nuevo = await generar()
    expect(await ver(viejo.token)).toEqual({ estado: 'vencida' })
    expect((await (await cambiar(viejo.token, correo('eva'), 'clave-vieja-1')).json()).error).toContain('ya no sirve')
    const fila = must(await svc.from('password_links').select('id, created_at, expires_at').eq('user_id', ids.eva).order('created_at', { ascending: false }).limit(1))[0]
    expect(Date.parse(fila.expires_at) - Date.parse(fila.created_at)).toBe(24 * 3_600_000)
    must(await svc.from('password_links').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', fila.id))
    expect((await (await cambiar(nuevo.token, correo('eva'), 'clave-nueva-3')).json()).error).toContain('ya no sirve')
    expect(await entra(correo('eva'), 'clave-nueva-3')).toBeNull()
  }, 30_000)

  it('si la clave no se llegó a cambiar, el enlace sigue sirviendo', async () => {
    const { token } = await generar()
    must(await svc.rpc('use_password_link', { p_token: token }))
    expect((await svc.rpc('use_password_link', { p_token: token })).error?.code).toBe('P0001')
    must(await svc.rpc('release_password_link', { p_token: token }))
    expect((await cambiar(token, correo('eva'), 'clave-nueva-4')).status).toBe(200)
  }, 30_000)

  it('un enlace reemplazado mientras se usaba no vuelve a servir', async () => {
    const { token } = await generar()
    must(await svc.rpc('use_password_link', { p_token: token }))
    const nuevo = await generar()
    must(await svc.rpc('release_password_link', { p_token: token }))
    expect(await ver(token)).toEqual({ estado: 'vencida' })
    expect((await (await cambiar(token, correo('eva'), 'clave-nueva-5')).json()).error).toContain('ya no sirve')
    expect(await ver(nuevo.token)).toEqual({ estado: 'vigente' })
  }, 30_000)

  it('queda registro de quién lo generó y si se usó', async () => {
    const filas = (must(await db.admin.rpc('platform_password_links')) as { correo: string; quien: string; estado: string }[]).filter(f => f.correo === correo('eva'))
    expect(filas.map(f => f.estado)).toEqual(['vigente', 'vencido', 'usado', 'vencido', 'vencido', 'usado', 'usado'])
    expect(new Set(filas.map(f => f.quien))).toEqual(new Set([correo('admin')]))
  })
})
