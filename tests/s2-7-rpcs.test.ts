// @vitest-environment node
import { existsSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { isValidBusinessConfigValue } from '../lib/business-config'
import { assertStagingEnvironment } from '../scripts/assert-stg'
import { generateTicketHash } from '../src/lib/upload/generate-ticket-hash'
import { QA_NORTE_CONFIG, QA_NORTE_VENTA as venta } from './helpers/synthetic-markers'

const norte = 'f203a8fe-fc04-40d8-bc08-3c7571b4c008'
const demo = 'bbbbbbbb-0000-0000-0000-000000000001'
const rolesDemo = ['OWNER', 'MANAGER', 'ENCARGADO', 'STAFF'] as const
const actores = [...rolesDemo, 'B_OWNER', 'ANON'] as const
type Actor = typeof actores[number]
// S2-12: encargado y staff no reciben P&L. qa-owner es encargado en Norte.
const leenPnlDemo: readonly Actor[] = ['OWNER', 'MANAGER']
const tablas = {
  get_comensales_full: 'comensales',
  get_daily_sales_full: 'facturacion',
  get_ticket_promedio_full: 'facturacion',
  get_weekly_sales_full: 'ventas',
  get_financial_results: 'monto',
} as const
const acumulados = {
  get_facturacion_kpis: 'fact_mes_acum',
  get_proyecciones_kpis: 'fact_acum',
} as const
const config = 'get_location_business_config'
const funciones = [...Object.keys(tablas), ...Object.keys(acumulados)] as
  (keyof typeof tablas | keyof typeof acumulados)[]

async function iniciar(actor: Actor) {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  if (actor === 'ANON') {
    expect((await db.auth.getSession()).data.session).toBeNull()
  } else {
    const { data, error } = await db.auth.signInWithPassword({
      email: process.env[`QA_${actor}_EMAIL`]!,
      password: process.env[`QA_${actor}_PASSWORD`]!,
    })
    if (error || !data.session) throw new Error(`Sesión inválida para ${actor}: ${error?.code}`)
    const id = process.env[`QA_${actor}_USER_ID`]
    if (id && data.user.id !== id) throw new Error(`Identidad inesperada para ${actor}`)
  }
  return db
}

// Oráculo independiente para incluir otras ventas que compartan día, semana o mes.
async function referencia(db: SupabaseClient) {
  const { data, count, error } = await db.from('sales_documents')
    .select('external_id,fecha_caja,hora,camarero,total,comensales,cliente,tipo_documento,punto_venta,zona,descuento,recargo,tipo_zona,ticket_hash',
      { count: 'exact' })
    .eq('location_id', norte)
    .not('fecha_caja', 'is', null)
    .order('fecha_caja', { ascending: false })
  if (error) throw new Error(`Referencia Norte: ${error.code}`)
  expect(data.length).toBe(count)
  const filas = data.filter(d => d.external_id === venta.external_id)
  expect(filas).toHaveLength(1)
  expect(filas[0]).toMatchObject(venta)
  expect(filas[0].ticket_hash).toBe(generateTicketHash(filas[0]))

  const lunes = new Date(venta.fecha_caja)
  lunes.setUTCDate(lunes.getUTCDate() - (lunes.getUTCDay() + 6) % 7)
  const semana = lunes.toISOString().slice(0, 10)
  const siguiente = new Date(lunes)
  siguiente.setUTCDate(lunes.getUTCDate() + 7)
  const fin = siguiente.toISOString().slice(0, 10)
  const dia = data.filter(d => d.fecha_caja === venta.fecha_caja)
  const mes = venta.fecha_caja.slice(0, 7)
  // Si el período de referencia cambia, el documento ya no prueba los acumulados.
  expect(data[0].fecha_caja.slice(0, 7)).toBe(mes)
  const suma = (docs: typeof data) =>
    docs.reduce((n, d) => n + Math.round(d.total * 100), 0) / 100
  const diaria = { fecha: venta.fecha_caja, facturacion: suma(dia) }
  return {
    get_comensales_full: {
      fecha: venta.fecha_caja,
      comensales: dia.filter(d => d.tipo_zona === 'SALON' && d.comensales > 0)
        .reduce((n, d) => n + d.comensales, 0),
    },
    get_daily_sales_full: diaria,
    get_ticket_promedio_full: diaria,
    get_weekly_sales_full: {
      semana, ventas: suma(data.filter(d => d.fecha_caja >= semana && d.fecha_caja < fin)),
    },
    [config]: QA_NORTE_CONFIG,
    ref_date: data[0].fecha_caja,
    totalMes: suma(data.filter(d => d.fecha_caja.startsWith(mes))),
  }
}

function sinDatos(nombre: string, datos: unknown) {
  if (!(nombre in acumulados)) return expect(datos).toEqual([])
  // Los dos objetos tienen claves incluso sin ventas. Solo estos campos admiten cero.
  expect(datos).toMatchObject({ ref_date: null })
  const ceros = ['dias_semana', 'dias_semana_comp', 'dias_mes_acum', 'prom_diario_semana', 'prom_diario_comp']
  for (const [k, v] of Object.entries(datos as Record<string, unknown>)) {
    expect(v, k).toBe(nombre === 'get_facturacion_kpis' && ceros.includes(k) ? 0 : null)
  }
}

describe.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('S2-7 · STG', () => {
  const clientes = {} as Record<Actor, SupabaseClient>
  let esperado: Awaited<ReturnType<typeof referencia>>

  beforeAll(async () => {
    assertStagingEnvironment()
    expect(process.env.NEXT_PUBLIC_SUPABASE_URL).toMatch(/^https:\/\/egjxyskqhnmuqwkrbshu\.supabase\.co\/?$/)
    if (existsSync('.env.stg-test-users')) process.loadEnvFile('.env.stg-test-users')
    for (const actor of actores) clientes[actor] = await iniciar(actor)
    esperado = await referencia(clientes.OWNER)
    expect(isValidBusinessConfigValue(QA_NORTE_CONFIG.key, QA_NORTE_CONFIG.value)).toBe(true)
  }, 60_000)

  async function consultar(actor: Actor, nombre: string, location: string) {
    const { data, error } = await clientes[actor].rpc(nombre, { p_location_id: location })
    if (error) throw new Error(`${actor} · ${nombre}: ${error.code}`)
    return data
  }

  for (const actor of actores) {
    for (const nombre of [...funciones, config] as const) {
      it(`Norte · ${actor} · ${nombre}`, async () => {
        const datos = await consultar(actor, nombre, norte)
        if (actor !== 'OWNER' || nombre === 'get_financial_results') return sinDatos(nombre, datos)
        if (nombre === 'get_facturacion_kpis' || nombre === 'get_proyecciones_kpis') {
          expect(datos).toMatchObject({ ref_date: esperado.ref_date, [acumulados[nombre]]: esperado.totalMes })
        } else {
          expect(datos).toContainEqual(expect.objectContaining(esperado[nombre]))
        }
      }, 15_000)
    }
  }

  for (const actor of rolesDemo) {
    for (const nombre of funciones) {
      it(`Demo Ituzaingó · ${actor} · ${nombre}`, async () => {
        const datos = await consultar(actor, nombre, demo)
        if (nombre === 'get_financial_results' && !leenPnlDemo.includes(actor)) return sinDatos(nombre, datos)
        if (nombre === 'get_facturacion_kpis' || nombre === 'get_proyecciones_kpis') {
          expect(datos).toMatchObject({
            ref_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            [acumulados[nombre]]: expect.any(Number),
          })
        } else {
          expect(Array.isArray(datos)).toBe(true)
          expect(datos.some((fila: Record<string, unknown>) => Number.isFinite(fila[tablas[nombre]]))).toBe(true)
        }
      }, 15_000)
    }
  }
})
