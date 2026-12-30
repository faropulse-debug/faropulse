// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { computePnL } from '@/lib/pnl/formulas'
import { buildPnl, buildSales, firstDay, LOCALES, USUARIOS } from '@/scripts/lib/cliente-prueba'

const TODAY = '2026-12-30'
const data = LOCALES.map(local => {
  const sales = buildSales(local, TODAY)
  const pnl = buildPnl(local, sales, TODAY)
  const totals = pnl.map(m => computePnL(m.inputs))
  const sum = (f: (t: typeof totals[number]) => number) => totals.reduce((s, t) => s + f(t), 0)
  return { local, sales, pnl, margin: sum(t => t.resultado_neto) / sum(t => t.total_ventas), ventas: sum(t => t.total_ventas) }
})
const [centro, norte, sur] = data

describe('Cliente de prueba', () => {
  it('da siempre los mismos datos para la misma fecha', () => {
    expect(buildSales(sur.local, TODAY)).toEqual(sur.sales)
  })

  it('cubre 13 meses en Centro y Norte y 3 en Sur, hasta ayer', () => {
    expect(data.map(d => firstDay(d.local, TODAY))).toEqual(['2025-12-01', '2025-12-01', '2026-09-30'])
    for (const { sales } of data) expect(sales.documents.at(-1)!.fecha_caja).toBe('2026-12-29')
  })

  it.each([
    ['2027-01-01', '2025-12-01', '2026-10-01'],
    ['2027-01-02', '2026-01-01', '2026-10-02'],
    ['2027-03-01', '2026-02-01', '2026-12-01'],
    ['2027-05-31', '2026-05-01', '2027-02-28'],
  ])('el %s también cubre 13 y 3 meses', (today, start, surStart) => {
    expect(data.map(d => firstDay(d.local, today))).toEqual([start, start, surStart])
    const months = new Set(buildSales(centro.local, today).documents.map(d => d.fecha_caja.slice(0, 7)))
    expect(months.size).toBe(13)
  })

  it.each(data)('$local.name: cada ticket suma sus ítems y no hay repetidos', ({ sales }) => {
    const byTicket = new Map<string, number>()
    for (const i of sales.items) byTicket.set(i.numero_ticket, (byTicket.get(i.numero_ticket) ?? 0) + i.precio_total)
    expect(sales.documents.filter(d => Math.abs(d.total - (byTicket.get(d.external_id) ?? NaN)) > 0.01 || !byTicket.has(d.external_id))).toEqual([])
    expect(sales.documents.filter(d => (d.comensales !== null) !== (d.tipo_zona === 'SALON'))).toEqual([])
    expect(new Set(sales.documents.map(d => d.ticket_hash)).size).toBe(sales.documents.length)
    expect(new Set(sales.items.map(i => i.item_hash)).size).toBe(sales.items.length)
  })

  it('el P&L tiene las mismas ventas que los tickets, solo en meses cerrados', () => {
    for (const { sales, pnl } of [centro, norte]) {
      expect(pnl.map(m => m.periodo)).toEqual(Array.from({ length: 12 }, (_, i) => i === 0 ? '2025-12' : `2026-${String(i).padStart(2, '0')}`))
      for (const { periodo, inputs } of pnl) {
        const month = sales.documents.filter(d => d.fecha_caja.startsWith(periodo))
        const total = (docs: typeof month) => docs.reduce((s, d) => s + d.total, 0)
        const apps = month.filter(d => d.tipo_zona === 'APLICACIONES'), salon = month.filter(d => d.tipo_zona !== 'APLICACIONES')
        const pnlMonth = computePnL(inputs)
        expect(pnlMonth.total_ventas).toBeCloseTo(total(month), 0)
        expect(pnlMonth.pesos_x_ticket).toBeCloseTo(total(salon) / salon.length, 0)
        expect(pnlMonth.pesos_x_pedido).toBeCloseTo(total(apps) / apps.length, 0)
        expect(inputs.tickets_takeaway).toBe(month.filter(d => d.tipo_zona === 'MOSTRADOR').length)
      }
    }
  })

  it('cada local cuenta su historia', () => {
    const share = (d: typeof centro, f: (x: number) => boolean) =>
      d.sales.documents.filter(x => f(x.descuento)).length / d.sales.documents.length
    expect(centro.margin).toBeGreaterThan(0.15)
    expect(centro.margin).toBeLessThan(0.25)
    expect(centro.pnl.at(-1)!.inputs.tickets_salon).toBeGreaterThan(centro.pnl[0].inputs.tickets_salon * 1.1)

    expect(norte.ventas).toBeGreaterThan(centro.ventas * 1.2)
    expect(norte.margin).toBeGreaterThan(0)
    expect(norte.margin).toBeLessThan(0.06)
    expect(share(norte, x => x > 0)).toBeGreaterThan(4 * share(centro, x => x > 0))
    expect(share(norte, x => x === 100)).toBeGreaterThan(4 * share(centro, x => x === 100))

    expect(sur.pnl).toEqual([])
    expect(sur.local.config).toBeNull()
  })

  it('reparte los locales como se pidió', () => {
    expect(USUARIOS.map(u => [u.role, ...u.locales.map(l => l.name)])).toEqual([
      ['owner', 'Centro', 'Norte', 'Sur'], ['manager', 'Norte'], ['encargado', 'Centro', 'Sur'],
    ])
  })
})
