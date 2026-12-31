import { computePnL, type PnLInputs } from './formulas'

export interface PnLRow {
  categoria: string
  concepto:  string
  monto:     number
}

export interface FinRow extends PnLRow {
  org_id:      string
  location_id: string
  periodo:     string
}

/** Las filas de financial_results de un mes, con su local y su organización. */
export function buildRows(inputs: PnLInputs, orgId: string, locationId: string, periodo: string): FinRow[] {
  return pnlRows(inputs).map(row => ({ org_id: orgId, location_id: locationId, periodo, ...row }))
}

/** Los conceptos del P&L de un mes. */
export function pnlRows(inputs: PnLInputs): PnLRow[] {
  const c = computePnL(inputs)

  const r = (categoria: string, concepto: string, monto: number): PnLRow => ({
    categoria, concepto, monto: parseFloat(monto.toFixed(2)),
  })

  return [
    // VENTAS — primarios
    r('VENTAS', 'VENTAS_SALON', inputs.ventas_salon),
    r('VENTAS', 'VENTAS_DELY',  inputs.ventas_dely),
    // VENTAS — calculado (VENTAS_NOCHE = total ventas)
    r('VENTAS', 'VENTAS_NOCHE', c.total_ventas),

    // VOLUMEN — primarios
    r('VOLUMEN', 'TICKETS_SALON',     inputs.tickets_salon),
    r('VOLUMEN', 'TICKETS_TAKEAWAY',  inputs.tickets_takeaway),
    r('VOLUMEN', 'TICKETS_DELY',      inputs.tickets_dely),

    // COSTOS VARIABLES — primarios
    r('COSTOS', 'PROTEINAS',        inputs.proteinas),
    r('COSTOS', 'LACTEOS_FIAMBRES', inputs.lacteos_fiambres),
    r('COSTOS', 'ALMACEN',          inputs.almacen),
    r('COSTOS', 'POSTRES_CAFE',     inputs.postres_cafe),
    r('COSTOS', 'PASTAS_EMPANADAS', inputs.pastas_empanadas),
    r('COSTOS', 'VERDURAS',         inputs.verduras),
    r('COSTOS', 'BOLLOS',           inputs.bollos),
    r('COSTOS', 'PORCION_MUZZA',    inputs.porcion_muzza),
    r('COSTOS', 'DESCARTABLE',      inputs.descartable),
    r('COSTOS', 'BEBIDAS',          inputs.bebidas),
    r('COSTOS', 'QUILMES',          inputs.quilmes),
    r('COSTOS', 'LIMPIEZA',         inputs.limpieza),
    // COSTOS — calculado
    r('COSTOS', 'TOTAL_COSTOS', c.total_costos),

    // GASTOS FIJOS — primarios
    r('GASTOS', 'SUELDOS_CARGAS', inputs.sueldos_cargas),
    r('GASTOS', 'LIQ_FINAL',      inputs.liq_final),
    r('GASTOS', 'ALQUILER',       inputs.alquiler),
    r('GASTOS', 'SERVICIOS',      inputs.servicios),
    r('GASTOS', 'HONORARIOS',     inputs.honorarios),
    r('GASTOS', 'GASTOS_VARIOS',  inputs.gastos_varios),
    r('GASTOS', 'MANTENIMIENTO',  inputs.mantenimiento),
    r('GASTOS', 'IMPUESTOS',      inputs.impuestos),
    r('GASTOS', 'TARJETAS',       inputs.tarjetas),
    r('GASTOS', 'APP_DELY',       inputs.app_dely),
    r('GASTOS', 'GS_BANCARIOS',   inputs.gs_bancarios),
    // GASTOS — calculado
    r('GASTOS', 'TOTAL_GASTOS', c.total_gastos),

    // REGALIAS — calculado
    r('REGALIAS', 'REGALIAS', c.regalias),

    // RESULTADO — calculado
    r('RESULTADO', 'RESULTADO_NETO', c.resultado_neto),
  ]
}
