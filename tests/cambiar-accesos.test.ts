// @vitest-environment node
// SF-9 contra STG: cambiar el rol, quitar el acceso y sumar o quitar dueños. Todo lo que crea se borra.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { POST as aceptarInvitacion } from '../app/api/invitacion/aceptar/route'
import { assertStagingEnvironment } from '../scripts/assert-stg'
import type { TeamChange } from '../lib/team'
import { totp } from './helpers/totp'

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('SF-9 · cambiar y quitar accesos · STG', () => {
  const marca = randomUUID(), CLAVE = `Clave-${randomUUID()}`
  const correo = (quien: string) => `qa-accesos-${quien}-${marca}@faropulse.test`
  const QUIENES = ['duena', 'socio', 'eva', 'vecino', 'admin'] as const
  type Quien = typeof QUIENES[number]
  const ids = {} as Record<Quien, string>, db = {} as Record<Quien, SupabaseClient>
  let svc: SupabaseClient, centro: string, norte: string, ajeno: string, org: string, otra: string

  const client = (key: string, name: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: `sf9-${name}` },
  })
  const must = <T,>({ data, error }: { data: T | null; error: { message: string } | null }) => { if (error) throw new Error(error.message); return data as T }
  const rolDe = async (quien: Quien, l = centro) =>
    must(await svc.from('memberships').select('role').eq('user_id', ids[quien]).eq('location_id', l).eq('is_active', true)).map(m => m.role)[0] ?? null
  const cambios = async () => (must(await db.duena.rpc('team_changes', { p_location_id: centro })) as TeamChange[]).map(c => `${c.persona}|${c.local}|${c.antes}|${c.ahora}|${c.quien}`)
  const aceptar = (token: string, email: string) =>
    aceptarInvitacion(new Request('http://localhost/', { method: 'POST', body: JSON.stringify({ token, correo: email, password: CLAVE }) }) as NextRequest)

  beforeAll(async () => {
    assertStagingEnvironment()
    svc = client(process.env.SUPABASE_SERVICE_ROLE_KEY!, 'svc')
    const orgs = must(await svc.from('organizations').insert([{ name: `Accesos ${marca}` }, { name: `Vecino ${marca}` }]).select('id'))
    ;[org, otra] = orgs.map(o => o.id)
    const filas = must(await svc.from('locations').insert([{ org_id: org, name: 'Centro' }, { org_id: org, name: 'Norte' }, { org_id: otra, name: 'Ajeno' }]).select('id, name'))
    ;[centro, norte, ajeno] = ['Centro', 'Norte', 'Ajeno'].map(n => filas.find(f => f.name === n)!.id)
    for (const quien of QUIENES) {
      const { data, error } = await svc.auth.admin.createUser({ email: correo(quien), password: CLAVE, email_confirm: true, user_metadata: { full_name: quien } })
      if (error) throw error
      ids[quien] = data.user.id
      must(await svc.from('profiles').update({ full_name: quien }).eq('id', ids[quien]))
    }
    must(await svc.from('platform_admins').insert({ user_id: ids.admin }))
    const acceso = (quien: Quien, org_id: string, location_id: string, role: string) => ({ user_id: ids[quien], org_id, location_id, role, is_active: true })
    must(await svc.from('memberships').insert([
      acceso('duena', org, centro, 'owner'), acceso('duena', org, norte, 'owner'), acceso('socio', org, centro, 'owner'),
      acceso('eva', org, centro, 'staff'), acceso('eva', org, norte, 'staff'), acceso('vecino', otra, ajeno, 'owner'),
    ]))
    for (const quien of QUIENES) {
      db[quien] = client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, quien)
      const { error } = await db[quien].auth.signInWithPassword({ email: correo(quien), password: CLAVE })
      if (error) throw error
    }
    const factor = must(await db.admin.auth.mfa.enroll({ factorType: 'totp' }))
    if (factor.type !== 'totp') throw new Error('factor')
    must(await db.admin.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }))
  }, 60_000)

  afterAll(async () => {
    const orgs = [org, otra].filter(Boolean)
    for (const t of ['memberships', 'invitations', 'locations']) await svc.from(t).delete().in('org_id', orgs)
    for (const id of orgs) for (let i = 0; i < 4 && (await svc.from('organizations').delete().eq('id', id)).error; i++);
    await svc.from('platform_admins').delete().eq('user_id', ids.admin)
    const { data } = await svc.from('profiles').select('id').like('email', `qa-accesos-%-${marca}@faropulse.test`)
    for (const p of data ?? []) await svc.auth.admin.deleteUser(p.id)
    expect((await svc.from('organizations').select('id').in('id', orgs)).data).toEqual([])
  }, 90_000)

  it('cambiar el rol y quitar el acceso tienen efecto en el momento, con la sesión ya abierta', async () => {
    const financiero = async () => (await db.eva.rpc('user_can_read_financials', { p_location_id: centro })).data
    const entra = async (l: string) => (await db.eva.rpc('user_has_membership', { p_location_id: l })).data
    expect(await financiero()).toBe(false)
    must(await db.duena.rpc('team_set_role', { p_location_id: centro, p_user_id: ids.eva, p_role: 'manager' }))
    expect(await financiero()).toBe(true)
    must(await db.socio.rpc('team_remove', { p_location_id: centro, p_user_id: ids.eva }))
    expect([await entra(centro), await entra(norte)]).toEqual([false, true])
    expect((await cambios()).slice(0, 2)).toEqual(['eva|Centro|manager|null|socio', 'eva|Centro|staff|manager|duena'])
  }, 30_000)

  it('nadie maneja lo que no le toca', async () => {
    const set = (quien: Quien, l: string, a: Quien, p_role = 'staff') => db[quien].rpc('team_set_role', { p_location_id: l, p_user_id: ids[a], p_role })
    const intentos = await Promise.all([
      set('eva', norte, 'eva', 'manager'), set('socio', norte, 'eva'), set('vecino', norte, 'eva'), set('duena', norte, 'eva', 'owner'),
      db.socio.rpc('team_remove', { p_location_id: norte, p_user_id: ids.eva }),
      db.eva.rpc('team_changes', { p_location_id: norte }),
      db.duena.rpc('platform_owners'), db.duena.rpc('platform_remove_owner', { p_location_id: centro, p_user_id: ids.socio }),
      db.duena.rpc('platform_invite_owner', { p_org_id: org, p_locations: [centro], p_name: 'x', p_email: correo('x') }),
      db.duena.rpc('membership_deactivate', { p_location_id: centro, p_user_id: ids.socio, p_owner_invitations: true }),
      db.duena.from('membership_changes').select('id'),
    ])
    expect(intentos.map(i => i.error?.code)).toEqual(Array(intentos.length).fill('42501'))
    // Un dueño no toca a otro dueño, ni a sí mismo.
    for (const a of ['socio', 'duena'] as const) {
      expect((await set('duena', centro, a)).error?.code).toBe('P0001')
      expect((await db.duena.rpc('team_remove', { p_location_id: centro, p_user_id: ids[a] })).error?.code).toBe('P0001')
    }
    expect([await rolDe('socio'), await rolDe('duena'), await rolDe('eva', norte)]).toEqual(['owner', 'owner', 'staff'])
  }, 30_000)

  it('a quien se le quitó el acceso no le sirve un enlace viejo', async () => {
    const token = must(await db.duena.rpc('team_invite', { p_name: 'Eva', p_email: correo('eva'), p_access: [{ local: centro, rol: 'staff' }] })) as string
    must(await svc.from('memberships').update({ is_active: true }).eq('user_id', ids.eva).eq('location_id', centro))
    must(await db.duena.rpc('team_remove', { p_location_id: centro, p_user_id: ids.eva }))
    expect(await aceptar(token, correo('eva'))).toMatchObject({ status: 410 })
    expect(await rolDe('eva')).toBeNull()
  }, 30_000)

  it('quitar el acceso a un local no toca lo que la invitación dice de los otros, ni la que hizo el administrador', async () => {
    const alta = async (quien: string) => {
      const { data, error } = await svc.auth.admin.createUser({ email: correo(quien), password: CLAVE, email_confirm: true })
      if (error) throw error
      must(await svc.from('memberships').insert({ user_id: data.user.id, org_id: org, location_id: centro, role: 'staff', is_active: false }))
      return data.user.id
    }
    const activar = async (id: string) => must(await svc.from('memberships').update({ is_active: true }).eq('user_id', id).eq('location_id', centro))
    const activos = async (id: string) => must(await svc.from('memberships').select('location_id, role').eq('user_id', id).eq('is_active', true))
    const [leo, mia] = [await alta('leo'), await alta('mia')]
    const equipo = must(await db.duena.rpc('team_invite', { p_name: 'Leo', p_email: correo('leo'), p_access: [{ local: centro, rol: 'staff' }, { local: norte, rol: 'staff' }] })) as string
    const dueno = must(await db.admin.rpc('platform_invite_owner', { p_org_id: org, p_locations: [centro, norte], p_name: 'Mia', p_email: correo('mia') })) as string
    // El socio es dueño solo de Centro.
    for (const id of [leo, mia]) { await activar(id); must(await db.socio.rpc('team_remove', { p_location_id: centro, p_user_id: id })) }
    expect(await aceptar(equipo, correo('leo'))).toMatchObject({ status: 200 })
    expect(await activos(leo)).toEqual([{ location_id: norte, role: 'staff' }])
    expect(await aceptar(dueno, correo('mia'))).toMatchObject({ status: 200 })
    expect((await activos(mia)).map(m => m.role)).toEqual(['owner', 'owner'])
    for (const l of [centro, norte]) must(await db.admin.rpc('platform_remove_owner', { p_location_id: l, p_user_id: mia }))
  }, 40_000)

  it('un local nunca queda sin dueño, ni con dos bajas a la vez', async () => {
    const quitar = (quien: Quien, l = centro) => db.admin.rpc('platform_remove_owner', { p_location_id: l, p_user_id: ids[quien] })
    expect((await quitar('duena', norte)).error?.message).toBe('Es la única persona dueña de ese local. Sumá otra antes de quitarla.')
    const juntas = await Promise.all([quitar('duena'), quitar('socio')])
    expect(juntas.filter(r => r.error === null)).toHaveLength(1)
    const quedan = [await rolDe('duena'), await rolDe('socio')]
    expect(quedan.filter(Boolean)).toEqual(['owner'])
  }, 30_000)

  it('el administrador suma otro dueño con un enlace, y puede cancelarlo', async () => {
    const invitar = (p_email: string, p_locations = [norte]) => db.admin.rpc('platform_invite_owner', { p_org_id: org, p_locations, p_name: 'Nora', p_email })
    expect((await invitar(correo('nora'), [ajeno])).error?.code).toBe('42501')
    expect((await invitar(correo('eva'))).error?.message).toContain('ya tiene acceso a: Norte')
    const token = must(await invitar(correo('nora'))) as string
    expect((await invitar(correo('nora'))).error?.message).toBe('Esa persona ya tiene una invitación pendiente.')
    expect(await aceptar(token, correo('nora'))).toMatchObject({ status: 200 })
    const duenos = must(await db.admin.rpc('platform_owners')) as { location_id: string; correo: string }[]
    expect(duenos.filter(d => d.location_id === norte).map(d => d.correo).sort()).toEqual([correo('duena'), correo('nora')].sort())
    expect((await cambios())[0]).toBe('Nora|Norte|null|owner|FaroPulse')

    expect((await invitar(correo('nora'))).error?.message).toBe('Esa persona ya es dueña de: Norte.')
    must(await invitar(correo('otro'), [centro, norte]))
    const pendiente = (must(await db.admin.rpc('platform_pending_owners')) as { invitation_id: string; correo: string; locales: string }[]).find(p => p.correo === correo('otro'))!
    expect(pendiente.locales).toBe('Centro, Norte')
    // Renovar deja la invitación a nombre de quien genera el enlace.
    must(await svc.from('invitations').update({ created_by: ids.duena }).eq('id', pendiente.invitation_id))
    must(await db.admin.rpc('platform_renew_owner_link', { p_invitation_id: pendiente.invitation_id, p_email: correo('otro') }))
    expect(must(await svc.from('invitations').select('created_by').eq('id', pendiente.invitation_id))).toEqual([{ created_by: ids.admin }])
    must(await db.admin.rpc('platform_cancel_owner_invitation', { p_invitation_id: pendiente.invitation_id }))
    expect((await db.admin.rpc('platform_cancel_owner_invitation', { p_invitation_id: pendiente.invitation_id })).error?.code).toBe('P0001')
  }, 40_000)
})
