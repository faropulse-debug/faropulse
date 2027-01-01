import { BUSINESS_CONFIG_KEYS, isValidBusinessConfigValue, type BusinessConfigLookup } from '@/lib/business-config'

/** Con qué se proyecta un local. Los porcentajes, de 0 a 100. */
export interface Assumptions {
  inversion_ars:            number
  /** De domingo a sábado, como getDay(). */
  comensales_por_dia:       number[]
  inflacion_mensual:        number
  delivery_pct:             number
  cv_pct_proyeccion:        number
  cf_crecimiento_mensual:   number
  regalias_pct:             number
  diciembre_estacional_pct: number
}

const KEYS = [
  'inversion_ars', 'comensales_por_dia', 'inflacion_mensual', 'delivery_pct',
  'cv_pct_proyeccion', 'cf_crecimiento_mensual', 'regalias_pct', 'diciembre_estacional_pct',
] as const satisfies readonly (keyof Assumptions)[]

/** Los supuestos del local, o los que le faltan. Con uno solo ausente no se proyecta. */
export function readAssumptions(config: BusinessConfigLookup): { assumptions: Assumptions } | { missing: string[] } {
  const missing = KEYS.filter(key => !isValidBusinessConfigValue(key, config[key]?.value))
  if (missing.length > 0) return { missing: missing.map(key => BUSINESS_CONFIG_KEYS[key].label) }
  return { assumptions: Object.fromEntries(KEYS.map(key => [key, config[key]!.value])) as unknown as Assumptions }
}

const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

/** "Lun-Mar 20 · Mié 35": de lunes a domingo, con los días seguidos iguales juntos. */
function dinersText(perDay: number[]): string {
  const groups: { from: number; to: number; n: number }[] = []
  for (const day of [1, 2, 3, 4, 5, 6, 0]) {
    const last = groups.at(-1)
    if (last && last.n === perDay[day]) last.to = day
    else groups.push({ from: day, to: day, n: perDay[day] })
  }
  return groups.map(g => `${DAYS[g.from]}${g.to === g.from ? '' : `-${DAYS[g.to]}`} ${g.n}`).join(' · ')
}

export const assumptionsText = (a: Assumptions) =>
  `Inflación ${a.inflacion_mensual}%/mes · CV ${a.cv_pct_proyeccion}% · CF crece ${a.cf_crecimiento_mensual}%/mes · Regalías ${a.regalias_pct}% · Delivery +${a.delivery_pct}% sobre salón · ` +
  `Diciembre +${a.diciembre_estacional_pct}% estacional · Comensales/día: ${dinersText(a.comensales_por_dia)}`
