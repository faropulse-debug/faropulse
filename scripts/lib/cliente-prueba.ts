/**
 * Datos del cliente de prueba "clienteprueba": inventados, y siempre iguales para una
 * misma fecha. Sin base de datos ni red: lo carga scripts/seed-cliente-prueba.ts.
 */
import type { PnLInputs } from '../../lib/pnl/formulas'
import { generateItemHash } from '../../src/lib/upload/generate-item-hash'
import { generateTicketHash } from '../../src/lib/upload/generate-ticket-hash'

export const ORG = { id: 'c11e0000-0000-4000-8000-000000000001', name: 'clienteprueba', slug: 'clienteprueba', plan: 'starter' }

type Zone = 'SALON' | 'MOSTRADOR' | 'APLICACIONES'

export interface Local {
  id: string
  name: string
  /** Meses de historia hasta ayer. Con calendar son meses calendario, desde el día 1. */
  months: number
  calendar: boolean
  ticketsPerDay: number
  /** Cambio mensual de la cantidad de tickets. */
  growth: number
  share: Record<Zone, number>
  discount: { rate: number; steps: number[]; courtesy: number }
  /** Costos sobre la venta sin descuentos; gastos sobre la venta promedio. null = sin P&L. */
  pnl: { costs: number; expenses: number } | null
  config: Record<string, { value: number | number[]; unit: string }> | null
}

const config = (inversion: number) => ({
  inversion_ars:           { value: inversion, unit: 'ARS' },
  benchmark_laboral_pct:   { value: 30,        unit: 'pct' },
  cv_umbral_saludable_pct: { value: 33,        unit: 'pct' },
  cv_umbral_elevado_pct:   { value: 38,        unit: 'pct' },
  mc_objetivo_pct:         { value: 0.65,      unit: 'ratio' },
  comensales_por_dia:       { value: [40, 25, 25, 30, 45, 80, 95], unit: 'comensales_dia' },
  inflacion_mensual:        { value: 2,  unit: 'pct' },
  delivery_pct:             { value: 20, unit: 'pct' },
  cv_pct_proyeccion:        { value: 32, unit: 'pct' },
  cf_crecimiento_mensual:   { value: 2,  unit: 'pct' },
  regalias_pct:             { value: 0,  unit: 'pct' },
  diciembre_estacional_pct: { value: 15, unit: 'pct' },
})

export const LOCALES: Local[] = [
  {
    id: 'c11e0000-0000-4000-8000-000000000011', name: 'Centro',
    months: 13, calendar: true, ticketsPerDay: 22, growth: 0.018,
    share: { SALON: 0.68, MOSTRADOR: 0.14, APLICACIONES: 0.18 },
    discount: { rate: 0.06, steps: [10, 15], courtesy: 0.004 },
    pnl: { costs: 0.30, expenses: 0.45 }, config: config(180_000_000),
  },
  {
    id: 'c11e0000-0000-4000-8000-000000000012', name: 'Norte',
    months: 13, calendar: true, ticketsPerDay: 39, growth: 0.002,
    share: { SALON: 0.55, MOSTRADOR: 0.10, APLICACIONES: 0.35 },
    discount: { rate: 0.38, steps: [20, 25, 30, 40], courtesy: 0.04 },
    pnl: { costs: 0.33, expenses: 0.52 }, config: config(210_000_000),
  },
  {
    id: 'c11e0000-0000-4000-8000-000000000013', name: 'Sur',
    months: 3, calendar: false, ticketsPerDay: 12, growth: 0.22,
    share: { SALON: 0.60, MOSTRADOR: 0.22, APLICACIONES: 0.18 },
    discount: { rate: 0.10, steps: [10, 15, 20], courtesy: 0.01 },
    pnl: null, config: null,
  },
]

const [CENTRO, NORTE, SUR] = LOCALES
export const USUARIOS = [
  { key: 'DUENO',     email: 'clienteprueba-dueno@faropulse.test',     name: 'Dueño de Prueba',     role: 'owner',     locales: [CENTRO, NORTE, SUR] },
  { key: 'GERENTE',   email: 'clienteprueba-gerente@faropulse.test',   name: 'Gerente de Prueba',   role: 'manager',   locales: [NORTE] },
  { key: 'ENCARGADO', email: 'clienteprueba-encargado@faropulse.test', name: 'Encargado de Prueba', role: 'encargado', locales: [CENTRO, SUR] },
]

/** Familia → producto → precio del primer mes. */
const MENU: Record<string, [string, number][]> = {
  ENTRADAS:   [['Tabla de quesos', 14500], ['Provoleta con tomates', 9800], ['Croquetas de espinaca', 8900], ['Hummus con pan de campo', 7600]],
  PLATOS:     [['Ojo de bife con papas', 24500], ['Bondiola braseada', 19800], ['Salmón con quinoa', 27500], ['Risotto de hongos', 18200], ['Pollo al limón', 16900]],
  SANDWICHES: [['Sándwich de pastrami', 13900], ['Hamburguesa de la casa', 14800], ['Tostado de campo', 9200]],
  ENSALADAS:  [['Ensalada César', 12400], ['Ensalada tibia de calabaza', 11800]],
  POSTRES:    [['Flan casero', 6200], ['Tarta de manzana', 7400], ['Mousse de chocolate', 6900]],
  BEBIDAS:    [['Agua sin gas', 2900], ['Limonada con menta', 4600], ['Gaseosa', 3400], ['Cerveza tirada', 5200]],
  VINOS:      [['Copa de malbec', 5800], ['Botella de cabernet', 21500]],
  CAFETERIA:  [['Café', 2700], ['Cortado', 2900]],
}
const CAMAREROS = ['Abril', 'Bautista', 'Emilia', 'Joaquín', 'Lola', 'Ramiro']
const PAGOS = ['EFECTIVO', 'TARJETA DEBITO', 'TARJETA CREDITO', 'QR', 'TRANSFERENCIA']
const WEEKDAY = [1.1, 0.6, 0.7, 0.85, 1, 1.35, 1.55]
const INFLATION = 0.021
const DAY = 86_400_000

const iso = (d: Date) => d.toISOString().slice(0, 10)
const r2 = (n: number) => Math.round(n * 100) / 100

/** Mulberry32 sembrado con texto: el mismo local y día da siempre los mismos tickets. */
function random(seed: string) {
  let a = 2166136261
  for (const c of seed) a = Math.imul(a ^ c.charCodeAt(0), 16777619)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Primer día con ventas. El último es siempre el día anterior a `today`. */
export function firstDay(local: Local, today: string): string {
  const d = new Date(`${today}T00:00:00Z`)
  if (local.calendar) {
    const last = new Date(d.getTime() - DAY)
    return iso(new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - local.months + 1, 1)))
  }
  // Si el mes de destino es más corto, su último día.
  const [year, month] = [d.getUTCFullYear(), d.getUTCMonth() - local.months]
  const lastOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return iso(new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), lastOfMonth))))
}

function chooseLines(zone: Zone, diners: number, night: boolean, rnd: () => number) {
  const lines = new Map<string, { familia: string; price: number; qty: number }>()
  const add = (familia: string) => {
    const [name, price] = MENU[familia][Math.floor(rnd() * MENU[familia].length)]
    const line = lines.get(name) ?? { familia, price, qty: 0 }
    line.qty += 1
    lines.set(name, line)
  }
  for (let i = 0; i < diners; i++) {
    const main = rnd()
    add(main < (night ? 0.68 : 0.45) ? 'PLATOS' : main < 0.85 ? 'SANDWICHES' : 'ENSALADAS')
    if (rnd() < (zone === 'SALON' ? 0.9 : 0.35)) add('BEBIDAS')
    if (rnd() < (zone === 'SALON' ? 0.3 : 0.1)) add('POSTRES')
    if (zone !== 'SALON') continue
    if (rnd() < 0.28) add('ENTRADAS')
    if (rnd() < (night ? 0.18 : 0.05)) add('VINOS')
    if (rnd() < (night ? 0.1 : 0.35)) add('CAFETERIA')
  }
  return lines
}

function buildDay(local: Local, day: string, monthIndex: number, firstNumber: number) {
  const rnd = random(`${local.id}|${day}`)
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  const expected = local.ticketsPerDay * (1 + local.growth) ** monthIndex * WEEKDAY[weekday]
  const count = Math.max(1, Math.round(expected * (0.85 + rnd() * 0.3)))
  const prices = (1 + INFLATION) ** monthIndex
  const org = { org_id: ORG.id, location_id: local.id }
  const documents = [], items = []

  for (let n = 0; n < count; n++) {
    const z = rnd()
    const zone: Zone = z < local.share.SALON ? 'SALON' : z < local.share.SALON + local.share.MOSTRADOR ? 'MOSTRADOR' : 'APLICACIONES'
    const night = rnd() < (zone === 'APLICACIONES' ? 0.8 : 0.6)
    const minutes = night ? 20 * 60 + Math.floor(rnd() * 210) : 12 * 60 + Math.floor(rnd() * 190)
    const hora = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
    const size = rnd()
    const diners = size < 0.12 ? 1 : size < 0.52 ? 2 : size < 0.74 ? 3 : size < 0.93 ? 4 : 5 + Math.floor(rnd() * 3)
    const d = rnd()
    const { courtesy, rate, steps } = local.discount
    const descuento = d < courtesy ? 100 : d < courtesy + rate ? steps[Math.floor(rnd() * steps.length)] : 0

    const external_id = String(firstNumber + n)
    const waiter = Math.floor(rnd() * CAMAREROS.length)
    const turno = night ? 'NOCHE' : 'MEDIODIA'
    const zona = zone === 'SALON' ? (rnd() < 0.7 ? 'SALA' : 'TERRAZA') : zone === 'MOSTRADOR' ? 'RETIRO' : 'APP'
    const tipo_documento = rnd() < 0.7 ? 'Factura Venta' : 'Factura Int. Venta'
    const camarero = zone === 'SALON' ? String(waiter + 1) : null
    const camarero_nombre = zone === 'SALON' ? CAMAREROS[waiter] : null

    let total = 0
    for (const [descripcion, line] of chooseLines(zone, zone === 'SALON' ? diners : Math.min(diners, 3), night, rnd)) {
      const precio_unitario = Math.round((line.price * prices) / 100) * 100
      const precio_total = r2(line.qty * precio_unitario * (1 - descuento / 100))
      total += precio_total
      items.push({
        ...org, external_id, numero_ticket: external_id, descripcion, familia: line.familia,
        cantidad: line.qty, precio_unitario, precio_total, descuento_global: descuento,
        fecha_caja: day, fecha_documento: day, fecha_item: `${day}T${hora}:00-03:00`,
        turno, tipo_zona: zone, zona, tipo_documento, camarero_nombre,
        item_hash: generateItemHash({ numero_ticket: external_id, fecha_caja: day, descripcion, cantidad: line.qty, precio_total, occurrence: 0 }),
      })
    }

    const document = {
      ...org, external_id, fecha: day, fecha_caja: day, hora, turno, total: r2(total), descuento, recargo: 0,
      comensales: zone === 'SALON' ? diners : null, camarero, camarero_nombre, cliente: null,
      punto_venta: local.name, tipo_documento, tipo_zona: zone, zona,
      formas_pago: descuento === 100 ? null : zone === 'APLICACIONES' ? 'APP ONLINE' : PAGOS[Math.floor(rnd() * PAGOS.length)],
    }
    documents.push({ ...document, ticket_hash: generateTicketHash(document) })
  }
  return { documents, items }
}

export type Documento = ReturnType<typeof buildDay>['documents'][number]
export type Item = ReturnType<typeof buildDay>['items'][number]

export function buildSales(local: Local, today: string): { documents: Documento[]; items: Item[] } {
  const start = new Date(`${firstDay(local, today)}T00:00:00Z`)
  const end = new Date(`${today}T00:00:00Z`)
  const documents: Documento[] = [], items: Item[] = []
  for (let t = start.getTime(); t < end.getTime(); t += DAY) {
    const day = new Date(t)
    const monthIndex = (day.getUTCFullYear() - start.getUTCFullYear()) * 12 + day.getUTCMonth() - start.getUTCMonth()
    const sales = buildDay(local, iso(day), monthIndex, documents.length + 1)
    for (const d of sales.documents) documents.push(d)
    for (const i of sales.items) items.push(i)
  }
  return { documents, items }
}

const COST_MIX = {
  proteinas: 0.34, lacteos_fiambres: 0.13, almacen: 0.12, postres_cafe: 0.06, pastas_empanadas: 0.03, verduras: 0.09,
  bollos: 0.02, porcion_muzza: 0, descartable: 0.05, bebidas: 0.09, quilmes: 0.04, limpieza: 0.03,
}
const EXPENSE_MIX = {
  sueldos_cargas: 0.60, liq_final: 0.01, alquiler: 0.13, servicios: 0.07, honorarios: 0.03,
  gastos_varios: 0.03, mantenimiento: 0.03, impuestos: 0.06, tarjetas: 0.03, gs_bancarios: 0.01,
}
/** Comisión de las aplicaciones de delivery sobre lo que venden. */
const APP_FEE = 0.25

/** El P&L de cada mes cerrado, con las mismas ventas que los tickets. */
export function buildPnl(local: Local, sales: { documents: Documento[]; items: Item[] }, today: string): { periodo: string; inputs: PnLInputs }[] {
  const { pnl } = local
  if (!pnl) return []
  const months = [...new Set(sales.documents.map(d => d.fecha_caja.slice(0, 7)))].filter(m => m < today.slice(0, 7)).sort()

  const byMonth = months.map((periodo, index) => {
    const docs = sales.documents.filter(d => d.fecha_caja.startsWith(periodo))
    const of = (...zones: Zone[]) => docs.filter(d => zones.includes(d.tipo_zona))
    const sum = (list: Documento[]) => r2(list.reduce((s, d) => s + d.total, 0))
    return {
      periodo, prices: (1 + INFLATION) ** index,
      gross: sales.items.filter(i => i.fecha_caja.startsWith(periodo)).reduce((s, i) => s + i.cantidad * i.precio_unitario, 0),
      // El P&L no tiene ventas de mostrador: van dentro de salón, y sus tickets también.
      // tickets_takeaway dice cuántos de esos son de mostrador.
      ventas_salon: sum(of('SALON', 'MOSTRADOR')), ventas_dely: sum(of('APLICACIONES')),
      tickets_salon: of('SALON', 'MOSTRADOR').length, tickets_takeaway: of('MOSTRADOR').length, tickets_dely: of('APLICACIONES').length,
    }
  })
  // Los gastos fijos siguen a los precios, no a las ventas: quien vende más, gana más.
  const usual = byMonth.reduce((s, m) => s + (m.ventas_salon + m.ventas_dely) / m.prices, 0) / byMonth.length

  return byMonth.map(({ periodo, prices, gross, ...ventas }) => {
    const rnd = random(`${local.id}|pnl|${periodo}`)
    const split = <T extends Record<string, number>>(mix: T, total: number) =>
      Object.fromEntries(Object.entries(mix).map(([k, share]) => [k, r2(total * share * (0.94 + rnd() * 0.12))])) as T
    return {
      periodo,
      inputs: {
        ...ventas,
        ...split(COST_MIX, gross * pnl.costs),
        ...split(EXPENSE_MIX, usual * prices * pnl.expenses),
        app_dely: r2(ventas.ventas_dely * APP_FEE),
        regalias_pct: 0,
      },
    }
  })
}
