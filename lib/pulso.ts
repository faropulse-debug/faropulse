/** Los períodos de El Pulso y con qué se comparan. Fechas 'YYYY-MM-DD', sin horas ni zonas. */

export type PulsoPeriod = 'semana' | 'mes' | '6m'
export interface DayRange { from: string; to: string }
export interface PulsoRange extends DayRange {
  /** El mismo tramo del período anterior, o null si no existe (un 30 contra febrero). */
  previous: DayRange | null
}

export interface PulsoTotals { ventas: number; tickets: number; comensales: number }
export type PulsoChanges = Record<'ventas' | 'tickets' | 'comensales' | 'ticketProm' | 'ticketPorPersona', number | null>

const pad = (n: number) => String(n).padStart(2, '0')
const addDays = (day: string, n: number) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + n)
  return date.toISOString().slice(0, 10)
}
const addMonths = (month: string, n: number) => {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n
  return `${Math.floor(index / 12)}-${pad(index % 12 + 1)}`
}
const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()

export function todayInArgentina(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/**
 * Cada período termina en `last`, el último día con ventas. El anterior se corta en el mismo
 * punto: un mes empezado contra uno entero siempre daría una caída. Un mes completo se compara
 * con el anterior completo, aunque tengan distinta cantidad de días.
 */
export function pulsoRanges(last: string): Record<PulsoPeriod, PulsoRange> {
  const month = last.slice(0, 7)
  const day = Number(last.slice(8, 10))
  const isComplete = day === daysIn(month)

  const months = (count: number): PulsoRange => {
    const end = addMonths(month, -count)
    const endDay = isComplete ? daysIn(end) : day
    return {
      from: `${addMonths(month, 1 - count)}-01`,
      to: last,
      previous: endDay > daysIn(end) ? null : { from: `${addMonths(month, 1 - 2 * count)}-01`, to: `${end}-${pad(endDay)}` },
    }
  }

  const weekday = new Date(`${last}T00:00:00Z`).getUTCDay() || 7
  const monday = addDays(last, 1 - weekday)
  return {
    semana: { from: monday, to: last, previous: { from: addDays(monday, -7), to: addDays(last, -7) } },
    mes: months(1),
    '6m': months(6),
  }
}

/**
 * Si el período anterior está entero: la historia empieza antes que él y, entre meses, ninguno
 * quedó sin ventas. A medias daría una suba que no existe.
 */
export function hasFullPrevious(period: PulsoPeriod, range: PulsoRange, firstDay: string | undefined, salesMonths: string[]): boolean {
  if (!range.previous || !firstDay || firstDay > range.previous.from) return false
  if (period === 'semana') return true
  const loaded = new Set(salesMonths)
  for (let m = range.previous.from.slice(0, 7); m <= range.previous.to.slice(0, 7); m = addMonths(m, 1)) {
    if (!loaded.has(m)) return false
  }
  return true
}

/** Variación en %. Sin base no hay porcentaje: null, no 0. */
const change = (current: number | null, previous: number | null) =>
  current !== null && previous !== null && previous > 0 ? ((current - previous) / previous) * 100 : null

export const perUnit = (total: number, units: number) => units > 0 ? total / units : null

export function pulsoChanges(current: PulsoTotals, previous: PulsoTotals | null): PulsoChanges {
  const compare = (value: (t: PulsoTotals) => number | null) => previous ? change(value(current), value(previous)) : null
  return {
    ventas: compare(t => t.ventas),
    tickets: compare(t => t.tickets),
    comensales: compare(t => t.comensales),
    ticketProm: compare(t => perUnit(t.ventas, t.tickets)),
    ticketPorPersona: compare(t => perUnit(t.ventas, t.comensales)),
  }
}

const fmtDay = (day: string) => day.split('-').reverse().join('/')
const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const weekdayName = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]

/** Las fechas que se suman, ni una más. */
export function rangeLabel(period: PulsoPeriod, { from, to }: DayRange): string {
  return period === 'semana'
    ? `${weekdayName(from)} ${fmtDay(from)} - ${weekdayName(to)} ${fmtDay(to)}`
    : `${fmtDay(from)} - ${fmtDay(to)}`
}
