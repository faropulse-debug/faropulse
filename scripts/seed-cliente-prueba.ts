/**
 * Cliente de prueba "clienteprueba", solo STG: tres locales con historias distintas y
 * tres usuarios. Los datos son inventados (scripts/lib/cliente-prueba.ts).
 *
 *   node --env-file=.env.local --import tsx scripts/seed-cliente-prueba.ts
 *   node --env-file=.env.local --import tsx scripts/seed-cliente-prueba.ts --borrar
 *
 * Volver a correrlo reemplaza los datos y los lleva hasta ayer: no duplica. --borrar
 * elimina el cliente entero, con sus usuarios. Las dos cosas tocan solo sus tres locales
 * y las cuentas que creó este script, que llevan una marca en app_metadata.
 * Las claves quedan en .env.stg-test-users y nunca se imprimen.
 */
import * as fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import { parseEnv } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { buildRows } from '../lib/pnl/rows'
import { assertStagingEnvironment } from './assert-stg'
import { buildPnl, buildSales, LOCALES, ORG, USUARIOS } from './lib/cliente-prueba'

const USERS_FILE = '.env.stg-test-users'
const BATCH = 1000

assertStagingEnvironment()
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
})

function check<R extends { data: unknown; error: { message: string } | null }>(result: R, what: string): R['data'] {
  if (result.error) throw new Error(`${what}: ${result.error.message}`)
  return result.data
}

/** De a cuatro a la vez: STG es chica. */
async function parallel(jobs: (() => Promise<unknown>)[]) {
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job()
  }))
}

async function insert(table: string, rows: object[]) {
  await parallel(Array.from({ length: Math.ceil(rows.length / BATCH) }, (_, i) => async () =>
    check(await db.from(table).insert(rows.slice(i * BATCH, (i + 1) * BATCH)), `Alta en ${table}`)))
}

/** Mes por mes: un solo DELETE de toda la historia supera el tiempo máximo de la base. */
async function clearSales(table: 'sales_documents' | 'sales_items', locationId: string) {
  const edge = async (ascending: boolean) => {
    const rows = check(await db.from(table).select('fecha_caja').eq('location_id', locationId)
      .order('fecha_caja', { ascending }).limit(1), `Lectura de ${table}`)
    return rows?.[0]?.fecha_caja as string | undefined
  }
  const first = await edge(true), last = await edge(false)
  if (!first || !last) return
  const jobs: (() => Promise<unknown>)[] = []
  for (let d = new Date(`${first.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 10) <= last;) {
    const from = d.toISOString().slice(0, 10)
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
    const to = d.toISOString().slice(0, 10)
    jobs.push(async () => check(await db.from(table).delete().eq('location_id', locationId)
      .gte('fecha_caja', from).lt('fecha_caja', to), `Baja en ${table}`))
  }
  await parallel(jobs)
}

async function clearLocal(locationId: string, extraTables: string[] = []) {
  await clearSales('sales_items', locationId)
  await clearSales('sales_documents', locationId)
  for (const table of ['financial_results', 'location_business_config', 'data_freshness', ...extraTables]) {
    check(await db.from(table).delete().eq('location_id', locationId), `Baja en ${table}`)
  }
}

/** Ids y correos son fijos: si algo ya es de otro, no se toca nada. */
async function assertOwn() {
  const org = check(await db.from('organizations').select('slug').eq('id', ORG.id).maybeSingle(), 'Lectura de organizations')
  const locations = check(await db.from('locations').select('org_id').in('id', LOCALES.map(l => l.id)), 'Lectura de locations')
  if ((org && org.slug !== ORG.slug) || locations?.some(l => l.org_id !== ORG.id)) {
    throw new Error('Los ids del cliente de prueba pertenecen a otro cliente')
  }
  for (const { email } of USUARIOS) await findUser(email)
}

/** La cuenta con ese correo, solo si la creó este script. */
async function findUser(email: string): Promise<string | undefined> {
  const id = check(await db.from('profiles').select('id').eq('email', email).maybeSingle(), 'Lectura de profiles')?.id
  if (!id) return undefined
  const { user } = check(await db.auth.admin.getUserById(id), `Lectura de ${email}`)
  if (user?.app_metadata.fixture !== ORG.slug) throw new Error(`${email} ya existe y no la creó este script`)
  return id
}

async function remove() {
  for (const local of LOCALES) {
    await clearLocal(local.id, ['upload_events', 'uploads', 'recipes', 'product_prices', 'stock_movements', 'location_pos_config', 'memberships'])
  }
  for (const user of USUARIOS) {
    const id = await findUser(user.email)
    if (id) check(await db.auth.admin.deleteUser(id), `Baja de ${user.email}`)
  }
  check(await db.from('locations').delete().eq('org_id', ORG.id), 'Baja de locations')
  check(await db.from('organizations').delete().eq('id', ORG.id), 'Baja de organizations')
  console.log(`OK — ${ORG.name} eliminado de STG`)
}

async function seedUsers() {
  const saved = parseEnv(fs.readFileSync(USERS_FILE, 'utf8'))
  for (const user of USUARIOS) {
    const key = `CLIENTEPRUEBA_${user.key}`
    let password = saved[`${key}_PASSWORD`]
    if (!password) {
      password = randomBytes(12).toString('base64url')
      fs.appendFileSync(USERS_FILE, `\n${key}_EMAIL=${user.email}\n${key}_PASSWORD=${password}\n`)
    }
    let id = await findUser(user.email)
    if (id) {
      check(await db.auth.admin.updateUserById(id, { password }), `Clave de ${user.email}`)
    } else {
      const { user: created } = check(await db.auth.admin.createUser({
        email: user.email, password, email_confirm: true, app_metadata: { fixture: ORG.slug },
      }), `Alta de ${user.email}`)
      id = created!.id
    }
    for (const local of user.locales) {
      check(await db.rpc('provision_membership', {
        p_user_id: id, p_org_id: ORG.id, p_location_id: local.id, p_role: user.role, p_full_name: user.name,
      }), `Membership de ${user.email}`)
    }
  }
}

async function seed() {
  if (!fs.existsSync(USERS_FILE)) throw new Error(`Falta ${USERS_FILE}`)
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
  check(await db.from('organizations').upsert(ORG), 'Alta de organizations')
  check(await db.from('locations').upsert(LOCALES.map(l => ({ id: l.id, org_id: ORG.id, name: l.name }))), 'Alta de locations')
  await seedUsers()

  for (const local of LOCALES) {
    const sales = buildSales(local, today)
    const pnl = buildPnl(local, sales, today)
    await clearLocal(local.id)
    await insert('sales_documents', sales.documents)
    await insert('sales_items', sales.items)
    await insert('financial_results', pnl.flatMap(m => buildRows(m.inputs, ORG.id, local.id, m.periodo)))
    await insert('location_business_config', Object.entries(local.config ?? {}).map(([key, c]) => ({ location_id: local.id, key, ...c })))
    await insert('data_freshness', [
      { location_id: local.id, dataset: 'sales_documents', rows_affected: sales.documents.length },
      { location_id: local.id, dataset: 'sales_items', rows_affected: sales.items.length },
    ])
    console.log(`OK — ${local.name}: ${sales.documents.length} tickets · ${sales.items.length} ítems · ${pnl.length} meses de P&L`)
  }
  console.log(`Usuarios: ${USUARIOS.map(u => u.email).join(', ')}. Claves en ${USERS_FILE}`)
}

assertOwn()
  .then(process.argv.includes('--borrar') ? remove : seed)
  .catch(err => { console.error('❌ ', err instanceof Error ? err.message : err); process.exit(1) })
