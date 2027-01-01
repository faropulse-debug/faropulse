// Con qué se compara cada período de El Pulso.
import { describe, expect, it } from 'vitest'
import { hasFullPrevious, pulsoChanges, pulsoRanges, rangeLabel, todayInArgentina } from '@/lib/pulso'

describe('períodos', () => {
  it('a mitad de mes, los mismos días del período anterior', () => {
    const r = pulsoRanges('2026-12-16') // miércoles
    expect(r.semana).toEqual({ from: '2026-12-14', to: '2026-12-16', previous: { from: '2026-12-07', to: '2026-12-09' } })
    expect(r.mes).toEqual({ from: '2026-12-01', to: '2026-12-16', previous: { from: '2026-11-01', to: '2026-11-16' } })
    expect(r['6m']).toEqual({ from: '2026-07-01', to: '2026-12-16', previous: { from: '2026-01-01', to: '2026-06-16' } })
  })

  it('un mes completo se compara con el anterior completo, aunque sea más corto o más largo', () => {
    expect(pulsoRanges('2026-03-31').mes.previous).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(pulsoRanges('2026-02-28').mes.previous).toEqual({ from: '2026-01-01', to: '2026-01-31' })
    expect(pulsoRanges('2026-12-31')['6m'].previous).toEqual({ from: '2026-01-01', to: '2026-06-30' })
  })

  it('si esos días no existen en el anterior, no hay con qué comparar', () => {
    expect(pulsoRanges('2026-03-30').mes.previous).toBeNull()
    expect(pulsoRanges('2026-08-30')['6m'].previous).toBeNull()
    expect(pulsoRanges('2028-02-29').mes.previous).toEqual({ from: '2028-01-01', to: '2028-01-31' })
  })

  it('cruza el año, y el domingo cierra la semana', () => {
    expect(pulsoRanges('2027-01-03').semana).toEqual({ from: '2026-12-28', to: '2027-01-03', previous: { from: '2026-12-21', to: '2026-12-27' } })
    expect(pulsoRanges('2027-01-03').mes.previous).toEqual({ from: '2026-12-01', to: '2026-12-03' })
    expect(pulsoRanges('2027-01-03')['6m'].from).toBe('2026-08-01')
  })

  it('la fecha es la de lo que se suma', () => {
    const r = pulsoRanges('2026-12-16')
    expect(rangeLabel('semana', r.semana)).toBe('Lun 14/12/2026 - Mié 16/12/2026')
    expect(rangeLabel('6m', r['6m'])).toBe('01/07/2026 - 16/12/2026')
  })

  it('el día es el de Argentina, no el de Londres', () => {
    expect(todayInArgentina(new Date('2027-01-01T02:00:00Z'))).toBe('2026-12-31')
  })
})

describe('período anterior entero', () => {
  const r = pulsoRanges('2026-12-16')
  const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']

  it('los 6 meses anteriores tienen que estar los 6', () => {
    expect(hasFullPrevious('6m', r['6m'], '2025-12-10', months)).toBe(true)
    expect(hasFullPrevious('6m', r['6m'], '2025-12-10', months.filter(m => m !== '2026-03'))).toBe(false)
  })

  it('si la historia empieza en el medio, no está entero', () => {
    expect(hasFullPrevious('6m', r['6m'], '2026-01-15', months)).toBe(false)
    expect(hasFullPrevious('mes', r.mes, '2026-11-02', ['2026-11'])).toBe(false)
    expect(hasFullPrevious('semana', r.semana, '2026-12-08', [])).toBe(false)
    expect(hasFullPrevious('mes', r.mes, undefined, ['2026-11'])).toBe(false)
  })
})

describe('variaciones', () => {
  const current = { ventas: 1200, tickets: 10, comensales: 30 }

  it('cada tarjeta calcula la suya', () => {
    const c = pulsoChanges(current, { ventas: 1000, tickets: 10, comensales: 20 })
    expect(c.ventas).toBeCloseTo(20); expect(c.tickets).toBe(0); expect(c.comensales).toBeCloseTo(50)
    expect(c.ticketProm).toBeCloseTo(20); expect(c.ticketPorPersona).toBeCloseTo(-20)
  })

  it('sin base no hay porcentaje, tampoco 0', () => {
    expect(Object.values(pulsoChanges(current, null))).toEqual([null, null, null, null, null])
    expect(Object.values(pulsoChanges(current, { ventas: 0, tickets: 0, comensales: 0 }))).toEqual([null, null, null, null, null])
    expect(pulsoChanges(current, { ventas: 1000, tickets: 10, comensales: 0 })).toMatchObject({ comensales: null, ticketPorPersona: null })
  })
})
