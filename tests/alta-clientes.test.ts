// @vitest-environment node
// SF-1 contra STG: administrador con doble verificación real, y las rutas de la app tal cual.
// Todo lo que crea tiene un nombre único, y se borra al terminar.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { POST as verInvitacion } from '../app/api/invitacion/route'
import { POST as aceptarInvitacion } from '../app/api/invitacion/aceptar/route'
import { assertStagingEnvironment } from '../scripts/assert-stg'
import { totp } from './helpers/totp'

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('SF-1 · alta de clientes · STG', () => {
  const marca = randomUUID()
  const correo = (quien: string) => `qa-alta-${quien}-${marca}@faropulse.test`
  const CLAVE = `Clave-${randomUUID()}`
  let svc: SupabaseClient, admin: SupabaseClient, adminId: string

  const client = (key: string, name: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: `sf1-${name}` },
  })
  const anon = (name: string) => client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, name)
  const crear = (cliente: string, locales: string[], email: string, nombre = 'Ana Demo') =>
    admin.rpc('platform_create_client', { p_client: `${cliente} ${marca}`, p_locations: locales, p_owner_name: nombre, p_owner_email: email })
  const llamar = async (ruta: (req: NextRequest) => Promise<Response>, body: object) => {
    const res = await ruta(new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) }) as NextRequest)
    return { status: res.status, body: await res.json() }
  }
  const orgs = async () => (await svc.from('organizations').select('id, name').like('name', `%${marca}`)).data!
  const cuantos = async () => (await orgs()).length

  beforeAll(async () => {
    assertStagingEnvironment()
    svc = client(process.env.SUPABASE_SERVICE_ROLE_KEY!, 'svc')
    const { data, error } = await svc.auth.admin.createUser({ email: correo('admin'), password: CLAVE, email_confirm: true })
    if (error) throw error
    adminId = data.user.id
    const alta = await svc.from('platform_admins').insert({ user_id: adminId })
    if (alta.error) throw alta.error
    admin = anon('admin')
    const signIn = await admin.auth.signInWithPassword({ email: correo('admin'), password: CLAVE })
    if (signIn.error) throw signIn.error
  }, 30_000)

  afterAll(async () => {
    const ids = (await orgs()).map(o => o.id)
    await svc.from('memberships').delete().in('org_id', ids)
    await svc.from('invitations').delete().in('org_id', ids)
    await svc.from('locations').delete().in('org_id', ids)
    // De a una y con reintento: cada borrado revisa las tablas de ventas, y juntas pasan el límite de tiempo.
    for (const id of ids) {
      for (let i = 0; i < 3 && (await svc.from('organizations').delete().eq('id', id)).error; i++);
    }
    const { data } = await svc.from('profiles').select('id').like('email', `qa-alta-%-${marca}@faropulse.test`)
    await Promise.all([...new Set([adminId, ...(data ?? []).map(p => p.id)])].filter(Boolean).map(id => svc.auth.admin.deleteUser(id)))
    expect(await cuantos()).toBe(0)
  }, 90_000)

  it('sin la doble verificación no crea nada', async () => {
    expect((await crear('Sin codigo', ['Uno'], correo('x'))).error?.code).toBe('42501')
    expect((await admin.rpc('platform_pending_owners')).error?.code).toBe('42501')
    expect(await cuantos()).toBe(0)

    const { data: factor, error } = await admin.auth.mfa.enroll({ factorType: 'totp' })
    if (error) throw error
    const verified = await admin.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) })
    if (verified.error) throw verified.error
  }, 20_000)

  it('todo o nada: un dato malo no deja nada creado', async () => {
    const malos = await Promise.all([
      crear('Malo', [], correo('x')), crear('Malo', ['Uno', '  '], correo('x')), crear('Malo', ['Uno', ' uno '], correo('x')),
      crear('Malo', ['Uno'], 'sin-arroba'), crear('Malo', ['Uno'], correo('x'), '  '), crear('Malo', ['Uno'], correo('admin')),
    ])
    expect(malos.map(m => m.error?.code)).toEqual(Array(6).fill('P0001'))
    expect(await cuantos()).toBe(0)
  }, 20_000)

  it('dos toques al botón crean un solo cliente', async () => {
    const dos = await Promise.all([crear('Doble', ['Uno'], correo('doble')), crear('Doble', ['Uno'], correo('doble'))])
    expect(dos.filter(d => !d.error)).toHaveLength(1)
    expect(dos.find(d => d.error)!.error!.message).toBe('Ya existe un cliente con ese nombre.')
  }, 20_000)

  it('el dueño abre el enlace, elige su clave y ve solo sus dos locales', async () => {
    const { data: token, error } = await crear('Grupo', ['Centro', 'Norte'], correo('ana').toUpperCase())
    expect(error).toBeNull()
    expect((await llamar(verInvitacion, { token })).body).toEqual({
      estado: 'vigente', cliente: `Grupo ${marca}`, nombre: 'Ana Demo',
      locales: [{ nombre: 'Centro', rol: 'owner' }, { nombre: 'Norte', rol: 'owner' }],
    })
    expect(await llamar(aceptarInvitacion, { token, correo: correo('ana'), password: 'corta' })).toMatchObject({ status: 400 })

    // Un correo mal cargado no crea una cuenta a nombre de otra persona.
    expect(await llamar(aceptarInvitacion, { token, correo: correo('otra'), password: CLAVE })).toMatchObject({ status: 403 })

    // Dos veces a la vez: el enlace sirve para una.
    const dos = await Promise.all([1, 2].map(() => llamar(aceptarInvitacion, { token, correo: correo('ana'), password: CLAVE })))
    expect(dos.filter(d => d.status === 200)).toHaveLength(1)
    expect(await llamar(aceptarInvitacion, { token, correo: correo('ana'), password: CLAVE })).toMatchObject({ status: 410 })
    expect((await llamar(verInvitacion, { token })).body).toEqual({ estado: 'usada' })

    const ana = anon('ana')
    expect((await ana.auth.signInWithPassword({ email: correo('ana'), password: CLAVE })).error).toBeNull()
    const { data } = await ana.from('memberships').select('role, is_active, locations(name)')
    expect(data!.map(m => [m.role, m.is_active, (m.locations as unknown as { name: string }).name]).sort()).toEqual([['owner', true, 'Centro'], ['owner', true, 'Norte']])
    // Nadie lee las invitaciones directamente, ni las acepta sin pasar por el servidor.
    expect((await ana.from('invitations').select('id')).error?.code).toBe('42501')
    expect((await ana.rpc('accept_invitation', { p_token: token, p_user_id: adminId })).error?.code).toBe('42501')
    expect((await ana.rpc('platform_create_client', { p_client: `X ${marca}`, p_locations: ['a'], p_owner_name: 'a', p_owner_email: 'a@b.co' })).error?.code).toBe('42501')
  }, 40_000)

  it('una cuenta que ya existe entra solo con su clave, y suma el cliente nuevo', async () => {
    const { data: token } = await crear('Segundo', ['Sur'], correo('ana'))
    // Ni el correo ni si ya tiene cuenta se le dicen a quien abre el enlace.
    expect(Object.keys((await llamar(verInvitacion, { token })).body).sort()).toEqual(['cliente', 'estado', 'locales', 'nombre'])
    const antes = anon('sesion-anterior')
    const permisoAnterior = (await antes.auth.signInWithPassword({ email: correo('ana'), password: CLAVE })).data.session!.access_token
    const leerConPermiso = () => fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/memberships?select=role`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: `Bearer ${permisoAnterior}` } })
    expect((await leerConPermiso()).ok).toBe(true)
    expect(await llamar(aceptarInvitacion, { token, correo: correo('ana'), password: 'otra-clave-cualquiera' })).toMatchObject({ status: 401 })
    expect(await llamar(aceptarInvitacion, { token, correo: correo('ana'), password: CLAVE })).toMatchObject({ status: 200 })
    // Una sesión abierta antes en otro lado no se puede renovar.
    // Y su permiso, que todavía no venció, ya no lee nada.
    const cerrada = await leerConPermiso()
    expect(cerrada.status).toBe(401)
    expect((await antes.auth.refreshSession()).error).not.toBeNull()
    const { data } = await svc.from('profiles').select('memberships(role)').eq('email', correo('ana')).single()
    expect(data!.memberships).toHaveLength(3)
  }, 30_000)

  it('si el enlace se renueva mientras lo aceptan, no queda una cuenta sin acceso', async () => {
    const { data: token } = await crear('Carrera', ['Este'], correo('carrera'))
    const org = (await orgs()).find(o => o.name.startsWith('Carrera'))!.id
    // Al crearse la cuenta, la invitación cambia: es lo que haría el administrador en ese instante.
    const original = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const res = await original(input, init)
      if (String(input instanceof Request ? input.url : input).endsWith('/auth/v1/admin/users')) {
        globalThis.fetch = original
        await svc.from('invitations').update({ token_hash: `renovado-${marca}` }).eq('org_id', org)
      }
      return res
    }
    try {
      expect(await llamar(aceptarInvitacion, { token, correo: correo('carrera'), password: CLAVE })).toMatchObject({ status: 410 })
    } finally { globalThis.fetch = original }
    expect((await svc.from('profiles').select('id').eq('email', correo('carrera'))).data).toEqual([])
  }, 30_000)

  it('un enlace nuevo mata al anterior, y uno vencido no sirve', async () => {
    const { data: viejo } = await crear('Tercero', ['Oeste'], correo('mal'))
    const org = (await orgs()).find(o => o.name.startsWith('Tercero'))!.id
    const { data: pendientes } = await admin.rpc('platform_pending_owners')
    const fila = pendientes.find((p: { org_id: string }) => p.org_id === org)
    expect(fila).toMatchObject({ nombre: 'Ana Demo', correo: correo('mal') })

    const { data: nuevo } = await admin.rpc('platform_renew_owner_link', { p_invitation_id: fila.invitation_id, p_email: correo('bien') })
    expect((await llamar(verInvitacion, { token: viejo })).body).toEqual({ estado: 'no_existe' })
    expect((await llamar(verInvitacion, { token: nuevo })).body).toMatchObject({ estado: 'vigente' })

    await svc.from('invitations').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', fila.invitation_id)
    expect((await llamar(verInvitacion, { token: nuevo })).body).toEqual({ estado: 'vencida' })
    expect(await llamar(aceptarInvitacion, { token: nuevo, correo: correo('bien'), password: CLAVE })).toMatchObject({ status: 410 })
  }, 30_000)
})
