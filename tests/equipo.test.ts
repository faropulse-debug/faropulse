// @vitest-environment node
// SF-2 contra STG: el dueño invita, y la base decide quién puede qué. Todo lo que crea se borra.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { POST as verInvitacion } from '../app/api/invitacion/route'
import { POST as aceptarInvitacion } from '../app/api/invitacion/aceptar/route'
import { assertStagingEnvironment } from '../scripts/assert-stg'
import type { TeamOverview } from '../lib/team'

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('SF-2 · el dueño invita a su equipo · STG', () => {
  const marca = randomUUID(), CLAVE = `Clave-${randomUUID()}`
  const correo = (quien: string) => `qa-equipo-${quien}-${marca}@faropulse.test`
  const local = {} as Record<'centro' | 'norte' | 'ajeno', string>
  const orgs: string[] = [], ids = {} as Record<string, string>
  const db = {} as Record<'duena' | 'socio' | 'gerente' | 'vecino', SupabaseClient>
  let svc: SupabaseClient

  const client = (key: string, name: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: `sf2-${name}` },
  })
  const must = <T,>({ data, error }: { data: T | null; error: { message: string } | null }) => { if (error) throw new Error(error.message); return data as T }
  const llamar = async (ruta: (req: NextRequest) => Promise<Response>, body: object) => {
    const res = await ruta(new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) }) as NextRequest)
    return { status: res.status, body: await res.json() }
  }
  const invitar = (quien: SupabaseClient, email: string, access: [string, string][], nombre = 'Eva') =>
    quien.rpc('team_invite', { p_name: nombre, p_email: email, p_access: access.map(([l, rol]) => ({ local: l, rol })) })
  const equipo = async (quien = db.duena) => must(await quien.rpc('team_overview', { p_location_id: local.centro })) as TeamOverview
  const aceptar = (token: string, email: string) => llamar(aceptarInvitacion, { token, correo: email, password: CLAVE })

  beforeAll(async () => {
    assertStagingEnvironment()
    svc = client(process.env.SUPABASE_SERVICE_ROLE_KEY!, 'svc')
    const [propia, ajena] = must(await svc.from('organizations').insert([{ name: `Equipo ${marca}` }, { name: `Vecino ${marca}` }]).select('id'))
    orgs.push(propia.id, ajena.id)
    const filas = must(await svc.from('locations').insert([{ org_id: propia.id, name: 'Centro' }, { org_id: propia.id, name: 'Norte' }, { org_id: ajena.id, name: 'Ajeno' }]).select('id, name'))
    const de = (n: string) => filas.find(f => f.name === n)!.id
    Object.assign(local, { centro: de('Centro'), norte: de('Norte'), ajeno: de('Ajeno') })
    await Promise.all((['duena', 'socio', 'gerente', 'vecino'] as const).map(async quien => {
      const { data, error } = await svc.auth.admin.createUser({ email: correo(quien), password: CLAVE, email_confirm: true })
      if (error) throw error
      ids[quien] = data.user.id
    }))
    const acceso = (quien: string, l: 'centro' | 'norte' | 'ajeno', role: string) => ({ user_id: ids[quien], org_id: l === 'ajeno' ? ajena.id : propia.id, location_id: local[l], role, is_active: true })
    must(await svc.from('memberships').insert([
      acceso('duena', 'centro', 'owner'), acceso('duena', 'norte', 'owner'), acceso('socio', 'centro', 'owner'),
      acceso('gerente', 'centro', 'manager'), acceso('vecino', 'ajeno', 'owner'),
    ]))
    await Promise.all((['duena', 'socio', 'gerente', 'vecino'] as const).map(async quien => {
      db[quien] = client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, quien)
      const { error } = await db[quien].auth.signInWithPassword({ email: correo(quien), password: CLAVE })
      if (error) throw error
    }))
  }, 40_000)

  afterAll(async () => {
    await svc.from('memberships').delete().in('org_id', orgs)
    await svc.from('invitations').delete().in('org_id', orgs)
    await svc.from('locations').delete().in('org_id', orgs)
    for (const id of orgs) for (let i = 0; i < 3 && (await svc.from('organizations').delete().eq('id', id)).error; i++);
    const { data } = await svc.from('profiles').select('id').like('email', `qa-equipo-%-${marca}@faropulse.test`)
    await Promise.all((data ?? []).map(p => svc.auth.admin.deleteUser(p.id)))
    expect((await svc.from('organizations').select('id').in('id', orgs)).data).toEqual([])
  }, 60_000)

  it('la persona invitada entra con un rol distinto en cada local', async () => {
    const token = must(await invitar(db.duena, correo('eva').toUpperCase(), [[local.centro, 'encargado'], [local.norte, 'staff']])) as string
    expect((await equipo()).pendientes).toMatchObject([{ nombre: 'Eva', correo: correo('eva'), vencida: false }])
    expect((await llamar(verInvitacion, { token })).body.locales).toEqual([{ nombre: 'Centro', rol: 'encargado' }, { nombre: 'Norte', rol: 'staff' }])
    expect(await aceptar(token, correo('eva'))).toMatchObject({ status: 200 })

    const { personas, pendientes } = await equipo()
    expect(pendientes).toEqual([])
    const accesos = personas.find(p => p.correo === correo('eva'))!.accesos
    expect(accesos).toHaveLength(2)
    expect(accesos).toEqual(expect.arrayContaining([{ local: local.centro, rol: 'encargado' }, { local: local.norte, rol: 'staff' }]))
    expect((await invitar(db.duena, correo('eva'), [[local.centro, 'manager']])).error?.message).toBe('Esa persona ya tiene acceso a: Centro.')
  }, 30_000)

  it('una clave corta recibe la misma respuesta, haya cuenta o no', async () => {
    const corta = async (email: string) => {
      const token = must(await invitar(db.duena, email, [[local.norte, 'staff']])) as string
      const res = await llamar(aceptarInvitacion, { token, correo: email, password: 'corta' })
      const { id } = (await equipo()).pendientes.find(p => p.correo === email)!
      must(await db.duena.rpc('team_cancel_invitation', { p_invitation_id: id }))
      return res
    }
    const conCuenta = await corta(correo('vecino'))
    expect(conCuenta).toMatchObject({ status: 400 })
    expect(await corta(correo('nadie'))).toEqual(conCuenta)
  }, 30_000)

  it('nadie da más de lo que tiene', async () => {
    const intentos = await Promise.all([
      invitar(db.duena, correo('x'), [[local.centro, 'owner']]),
      invitar(db.duena, correo('x'), [[local.centro, 'super_admin']]),
      invitar(db.duena, correo('x'), [[local.centro, 'staff'], [local.ajeno, 'staff']]),
      invitar(db.socio, correo('x'), [[local.norte, 'staff']]),
      invitar(db.gerente, correo('x'), [[local.centro, 'staff']]),
      invitar(db.vecino, correo('x'), [[local.centro, 'staff']]),
      db.gerente.rpc('team_overview', { p_location_id: local.centro }),
      db.vecino.rpc('team_overview', { p_location_id: local.centro }),
      db.duena.rpc('team_check_email', { p_email: correo('x') }),
    ])
    expect(intentos.map(i => i.error?.code)).toEqual(Array(9).fill('42501'))
  }, 20_000)

  it('cada dueño ve y maneja solo lo de sus locales', async () => {
    must(await invitar(db.duena, correo('dos'), [[local.centro, 'staff'], [local.norte, 'staff']]))
    const deSocio = await equipo(db.socio)
    expect(deSocio.locales.map(l => l.nombre)).toEqual(['Centro'])
    expect(deSocio.pendientes).toEqual([])
    expect(new Set(deSocio.personas.flatMap(p => p.accesos.map(a => a.local)))).toEqual(new Set([local.centro]))

    const { id } = (await equipo()).pendientes[0]
    for (const otro of [db.socio, db.gerente, db.vecino]) {
      expect((await otro.rpc('team_cancel_invitation', { p_invitation_id: id })).error?.code).toBe('P0001')
      expect((await otro.rpc('team_renew_invitation', { p_invitation_id: id, p_email: correo('x') })).error?.code).toBe('P0001')
    }
    must(await db.duena.rpc('team_cancel_invitation', { p_invitation_id: id }))
    expect((await equipo()).pendientes).toEqual([])
  }, 30_000)

  it.each([['cambia de rol', { role: 'staff' }, { role: 'owner' }], ['pierde el acceso', { is_active: false }, { is_active: true }]])('si quien invitó %s, su enlace no sirve más', async (_, pierde, recupera) => {
    const email = correo('role' in pierde ? 'tres' : 'ocho')
    const token = must(await invitar(db.socio, email, [[local.centro, 'manager']])) as string
    must(await svc.from('memberships').update(pierde).eq('user_id', ids.socio))
    expect((await llamar(verInvitacion, { token })).body).toEqual({ estado: 'vencida' })
    expect(await aceptar(token, email)).toMatchObject({ status: 410 })
    expect((await svc.from('profiles').select('id').eq('email', email)).data).toEqual([])

    // Aunque vuelva a ser dueño, el enlace viejo sigue muerto.
    must(await svc.from('memberships').update(recupera).eq('user_id', ids.socio))
    expect((await llamar(verInvitacion, { token })).body).toEqual({ estado: 'vencida' })
    expect(await aceptar(token, email)).toMatchObject({ status: 410 })

    // Otro dueño del mismo local la puede renovar a su nombre.
    const { id } = (await equipo()).pendientes[0]
    const nuevo = must(await db.duena.rpc('team_renew_invitation', { p_invitation_id: id, p_email: email })) as string
    expect((await llamar(verInvitacion, { token })).body).toEqual({ estado: 'no_existe' })
    expect(await aceptar(nuevo, email)).toMatchObject({ status: 200 })
  }, 30_000)
  it('no confirma un rol que no dio: avisa antes, o al aceptar', async () => {
    const uno = must(await invitar(db.duena, correo('cuatro'), [[local.norte, 'staff']])) as string
    expect((await invitar(db.duena, correo('cuatro'), [[local.norte, 'manager']])).error?.message).toContain('ya tiene una invitación pendiente para: Norte')
    // El socio invita a Centro; mientras tanto, la dueña le da acceso a ese mismo local.
    const dos = must(await invitar(db.socio, correo('cinco'), [[local.centro, 'manager']])) as string
    const { data } = await svc.auth.admin.createUser({ email: correo('cinco'), password: CLAVE, email_confirm: true })
    must(await svc.from('memberships').insert({ user_id: data.user!.id, org_id: orgs[0], location_id: local.centro, role: 'staff', is_active: true }))
    expect(await aceptar(dos, correo('cinco'))).toEqual({ status: 409, body: { error: 'Ya tenés acceso a: Centro. Pedile a quien te invitó que haga el cambio.' } })
    expect((await llamar(verInvitacion, { token: dos })).body.estado).toBe('vigente')
    expect(await aceptar(uno, correo('cuatro'))).toMatchObject({ status: 200 })

    // Con un local ocupado y otro libre, no se da ninguno de los dos.
    const ambos = must(await invitar(db.duena, correo('siete'), [[local.centro, 'manager'], [local.norte, 'manager']])) as string
    const siete = (await svc.auth.admin.createUser({ email: correo('siete'), password: CLAVE, email_confirm: true })).data.user!.id
    must(await svc.from('memberships').insert({ user_id: siete, org_id: orgs[0], location_id: local.centro, role: 'staff', is_active: true }))
    expect(await aceptar(ambos, correo('siete'))).toMatchObject({ status: 409 })
    expect((await svc.from('memberships').select('location_id, role').eq('user_id', siete)).data).toEqual([{ location_id: local.centro, role: 'staff' }])

    // Corregir el correo por el de alguien que ya está tampoco pasa.
    must(await invitar(db.duena, correo('seis'), [[local.norte, 'manager']]))
    const { id } = (await equipo()).pendientes.find(p => p.correo === correo('seis'))!
    expect((await db.duena.rpc('team_renew_invitation', { p_invitation_id: id, p_email: correo('cuatro') })).error?.message).toBe('Esa persona ya tiene acceso a: Norte.')
  }, 30_000)
})
