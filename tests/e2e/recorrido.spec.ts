// El recorrido de un dueño, en navegador y contra STG: ingresar, elegir local, ver el
// Resumen, cargar ventas, guardar un P&L y cerrar sesión. Usa un cliente inventado que crea
// para esta corrida y borra al terminar. Sin RUN_E2E_STG=true no se ejecuta.
//
// Queda a propósito: la cuenta CORREO, sin locales y con una clave que nadie conoce, y sus
// líneas en upload_events, que es un registro que la base no deja borrar.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import * as XLSX from 'xlsx'
import { assertStagingEnvironment } from '../../scripts/assert-stg'

test.skip(process.env.RUN_E2E_STG !== 'true', 'Se conecta a STG: correr con RUN_E2E_STG=true')
test.describe.configure({ mode: 'serial', retries: 0 })

const marca = randomUUID()
const CORREO = 'qa-recorrido@faropulse.test'
const CLAVE = `Clave-${randomUUID()}`

// El mes pasado, siempre cerrado: ventas y P&L van al mismo mes.
const hoy = new Date()
const mes = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
// Fechas como número de Excel, igual que en el reporte de Maxirest.
const dia = (d: number) => Date.UTC(+mes.slice(0, 4), +mes.slice(5) - 1, d) / 86_400_000 + 25_569

// Tres ventas y una nota de crédito: el neto tiene que restarla.
const VENTAS = [
  { Numero: '1', dia: 5, Total: 20000, Comensales: 2, Tipo: 'FCB' },
  { Numero: '2', dia: 6, Total: 15500, Comensales: 1, Tipo: 'FCB' },
  { Numero: '3', dia: 6, Total: 14500, Comensales: 3, Tipo: 'FCB' },
  { Numero: '4', dia: 7, Total: -5000, Comensales: 0, Tipo: 'NCB' },
]
const NETO = '$45K', GANANCIA = 'el local ganó $30.750' // 45.000 - 12.000 de costos - 5 % de regalías

function excelDeVentas() {
  const hoja = XLSX.utils.json_to_sheet(VENTAS.map(v => ({
    Sucursal: 'Inventada', Numero: v.Numero, Fecha: dia(v.dia), 'Fecha Caja': dia(v.dia), Hora: 0.5625, Camarero: '1', 'Camarero Nombre': 'Inventado',
    Total: v.Total, Comensales: v.Comensales, Cliente: 'Inventado', 'Tipo Documento': v.Tipo, 'Punto Venta': '1', Zona: 'SALON',
    Descuento: 0, Recargo: 0, Turno: 'MEDIODIA', 'Formas Pago': 'EFECTIVO', 'Tipo Zona': 'SALON',
  })))
  const libro = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(libro, hoja, 'ventas')
  return { name: 'ventas.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) as Buffer }
}

let svc: SupabaseClient, page: Page
let orgId = ''
const local: Record<string, string> = {}
const must = <T,>({ data, error }: { data: T | null; error: { message: string } | null }) => { if (error) throw new Error(error.message); return data as T }

// Todas las tablas que guardan algo de un local, según la base: una tabla nueva entra sola.
async function tablasPorLocal(): Promise<string[]> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
  const { definitions, paths } = await res.json() as { definitions: Record<string, { properties?: Record<string, unknown> }>; paths: Record<string, { delete?: unknown }> }
  const tablas = Object.keys(definitions).filter(t => definitions[t].properties?.location_id && paths[`/${t}`]?.delete)
  expect(tablas).toEqual(expect.arrayContaining(['sales_documents', 'financial_results', 'memberships', 'upload_events']))
  return tablas.filter(t => t !== 'upload_events')
}

async function borrar(org: string): Promise<string[]> {
  const ids = must(await svc.from('locations').select('id').eq('org_id', org)).map(l => l.id), tablas = await tablasPorLocal()
  // Dos vueltas: una tabla puede depender de otra que se borra después.
  for (let i = 0; i < 2; i++) for (const t of tablas) await svc.from(t).delete().in('location_id', ids)
  await svc.from('locations').delete().in('id', ids)
  for (let i = 0; i < 3 && (await svc.from('organizations').delete().eq('id', org)).error; i++);

  const quedo: string[] = []
  await Promise.all(tablas.map(async t => {
    const { count, error } = await svc.from(t).select('*', { count: 'exact', head: true }).in('location_id', ids)
    if (error || count) quedo.push(`${t}: ${error?.message ?? count}`)
  }))
  if (must(await svc.from('organizations').select('id').eq('id', org)).length) quedo.push('organizations')
  return quedo
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000)
  assertStagingEnvironment()
  svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })

  // Una corrida cortada pudo dejar su cliente. Si es reciente, puede ser otra en curso: no se toca.
  for (const o of must(await svc.from('organizations').select('id, created_at').like('name', 'Recorrido %'))) {
    if (Date.now() - Date.parse(o.created_at) < 20 * 60_000) throw new Error('Hay otro recorrido en curso contra STG. Probá de nuevo en unos minutos.')
    expect(await borrar(o.id)).toEqual([])
  }

  const perfil = must(await svc.from('profiles').select('id').eq('email', CORREO))[0]
  const { data, error } = perfil
    ? await svc.auth.admin.updateUserById(perfil.id, { password: CLAVE })
    : await svc.auth.admin.createUser({ email: CORREO, password: CLAVE, email_confirm: true })
  if (error || !data.user) throw error ?? new Error('sin cuenta')
  const user_id = data.user.id

  orgId = must(await svc.from('organizations').insert({ name: `Recorrido ${marca}` }).select('id'))[0].id
  for (const l of must(await svc.from('locations').insert([{ org_id: orgId, name: 'Centro' }, { org_id: orgId, name: 'Norte' }]).select('id, name'))) local[l.name] = l.id
  const { error: sinAcceso } = await svc.from('memberships').insert(Object.values(local).map(location_id => ({ user_id, org_id: orgId, location_id, role: 'owner', is_active: true })))
  if (sinAcceso) throw sinAcceso
  page = await (await browser.newContext()).newPage()
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  await page?.context().close()
  if (orgId) expect(await borrar(orgId), 'STG tiene que quedar limpio').toEqual([])
})

async function abrir(nombre: 'Centro' | 'Norte', modulo: string) {
  await page.goto('/role-select')
  await page.getByRole('button', { name: nombre }).click()
  await expect(page.getByText(`¿Qué querés hacer en ${nombre}?`)).toBeVisible()
  await page.getByRole('button', { name: modulo }).click()
}

test('ingresa y elige entre sus dos locales', async () => {
  await page.goto('/login')
  await page.locator('input[type=email]').fill(CORREO)
  await page.locator('input[type=password]').fill(CLAVE)
  await page.getByRole('button', { name: 'ACCEDER' }).click()
  await page.waitForURL('**/role-select')
  await expect(page.getByRole('button', { name: 'Centro' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Norte' })).toBeVisible()
})

test('un local sin ventas no muestra números inventados', async () => {
  await abrir('Centro', 'Datos de Negocio')
  await expect(page.getByRole('button', { name: 'Resumen' })).toBeVisible()
  await expect(page.getByText('Falta cargar el P&L', { exact: false })).toBeVisible()
  await expect(page.getByText(NETO)).toHaveCount(0)
})

test('carga las ventas: primero las muestra, después las guarda', async () => {
  await abrir('Centro', 'Carga de Información')
  await page.locator('input[type=file]').first().setInputFiles(excelDeVentas())
  await page.getByRole('button', { name: 'Previsualizar' }).first().click()
  await expect(page.getByRole('button', { name: 'Aplicar' })).toBeVisible()
  const enBase = async () => must(await svc.from('sales_documents').select('total, location_id').in('location_id', Object.values(local)))
  expect(await enBase()).toEqual([])

  await page.getByRole('button', { name: 'Aplicar' }).click()
  await expect(page.getByText('✓ Carga exitosa')).toBeVisible()
  const filas = await enBase()
  expect(filas).toHaveLength(VENTAS.length)
  expect(filas.every(f => f.location_id === local.Centro)).toBe(true)
})

test('guarda el P&L del mes', async () => {
  await page.goto('/dashboard/pnl')
  await page.locator('input[type=month]').fill(mes)
  const campos = page.locator('input[type=number]')
  await campos.nth(0).fill('45000')
  await campos.nth(5).fill('12000')
  await page.locator('label', { hasText: '% Regalías' }).locator('..').locator('input').fill('5')
  await page.getByRole('button', { name: 'Confirmar y Guardar' }).click()
  await expect(page.getByText('guardado', { exact: false })).toBeVisible()
  const filas = must(await svc.from('financial_results').select('periodo, monto').eq('location_id', local.Centro))
  expect([...new Set(filas.map(f => f.periodo))]).toEqual([mes])
  expect(filas.map(f => Number(f.monto))).toContain(45000)
})

test('el Resumen muestra lo cargado, y solo en ese local', async () => {
  await abrir('Centro', 'Datos de Negocio')
  await expect(page.getByText(NETO).first()).toBeVisible()
  await expect(page.getByText(GANANCIA)).toBeVisible()
  await page.screenshot({ path: 'test-results/resumen-centro.png', fullPage: true })
  await abrir('Norte', 'Datos de Negocio')
  await expect(page.getByText('Falta cargar el P&L', { exact: false })).toBeVisible()
  await expect(page.getByText(NETO)).toHaveCount(0)
  await page.screenshot({ path: 'test-results/resumen-norte.png', fullPage: true })
})

test('cierra sesión y ya no puede volver a entrar sin la clave', async () => {
  await page.goto('/role-select')
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await page.waitForURL('**/login')
  await page.goto('/dashboard/owner/v2')
  await page.waitForURL('**/login')
})
