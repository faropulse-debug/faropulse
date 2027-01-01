// Un local nuevo no ve pedidos que no existen ni datos de otro. Lo simulado es la base.
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PnlPage from '@/app/dashboard/pnl/page'
import { BUSINESS_CONFIG_KEYS, type BusinessConfigKey } from '@/lib/business-config'
import { DashboardDataProvider } from '@/providers/DashboardDataProvider'
import { AlertasSection } from '@/src/components/widgets/sections/AlertasSection'
import { ElPulsoSection } from '@/src/components/widgets/sections/ElPulsoSection'
import { EstadoNegocioSection } from '@/src/components/widgets/sections/EstadoNegocioSection'
import { ProyeccionSection } from '@/src/components/widgets/sections/ProyeccionSection'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
type Answer = { data: unknown; error: { message: string } | null }
let answers: Record<string, (args: Record<string, string>) => Answer>
const rpc = (name: string, args: Record<string, string>) => {
  const result = Promise.resolve(answers[name]?.(args) ?? { data: [], error: null })
  const chain = Object.assign(result, { order: () => chain, range: () => result })
  return chain
}
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc, auth: { refreshSession: async () => ({ error: null }) } }) }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ locationId: 'local-1', orgId: 'org-1' }) }))

const ok = (data: unknown): Answer => ({ data, error: null })
const config = (values: Partial<Record<BusinessConfigKey, unknown>>) => ok(Object.entries(values).map(([key, value]) => ({ key, value, unit: BUSINESS_CONFIG_KEYS[key as BusinessConfigKey].unit, updated_at: '2026-01-01' })))
const COMPLETA = {
  inversion_ars: 120_000_000, comensales_por_dia: [30, 10, 10, 15, 15, 50, 60], inflacion_mensual: 2.5, delivery_pct: 12,
  cv_pct_proyeccion: 31, cf_crecimiento_mensual: 1, regalias_pct: 3, diciembre_estacional_pct: 20,
}
const PNL = [['VENTAS_NOCHE', 50_000_000], ['TOTAL_COSTOS', 17_000_000], ['TOTAL_GASTOS', 20_000_000], ['RESULTADO_NETO', 13_000_000]]
  .map(([concepto, monto]) => ({ periodo: '2026-10', categoria: 'X', concepto, monto }))

let root: Root, box: HTMLElement
const text = () => box.textContent ?? ''
const settle = () => act(async () => { for (let i = 0; i < 15; i++) await new Promise(r => setTimeout(r, 0)) })
const show = async (node: ReactNode) => { await act(async () => root.render(<DashboardDataProvider locationId="local-1">{node}</DashboardDataProvider>)); await settle() }

beforeEach(() => {
  answers = {}
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  box = document.body.appendChild(document.createElement('div')); root = createRoot(box)
})
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('sin supuestos no proyecta: dice qué falta, y no muestra los de otro local', async () => {
  answers.get_financial_results = () => ok(PNL)
  await show(<ProyeccionSection locationId="local-1" />)
  expect(text()).toContain('Todavía no podemos proyectar este local')
  for (const label of ['Inversión total del negocio', 'Comensales por día', 'Regalías sobre ventas', 'Inflación mensual']) expect(text()).toContain(label)
  expect(text()).not.toMatch(/\d/)
})

it('con un solo supuesto ausente tampoco, y nombra solo ese', async () => {
  const { inversion_ars: _, ...casi } = COMPLETA
  answers.get_financial_results = () => ok(PNL); answers.get_location_business_config = () => config(casi)
  await show(<ProyeccionSection locationId="local-1" />)
  expect([...box.querySelectorAll('li')].map(li => li.textContent)).toEqual(['Inversión total del negocio'])
})

it('con los suyos, proyecta con los suyos', async () => {
  answers.get_financial_results = () => ok(PNL); answers.get_location_business_config = () => config(COMPLETA)
  await show(<ProyeccionSection locationId="local-1" />)
  expect(text()).toContain('Inflación 2.5%/mes · CV 31% · CF crece 1%/mes · Regalías 3% · Delivery +12% sobre salón · Diciembre +20% estacional · Comensales/día: Lun-Mar 10 · Mié-Jue 15 · Vie 50 · Sáb 60 · Dom 30')
  expect(text()).toContain('PROY (14M)')
})

it('si la configuración no carga, lo dice y no afirma que falte', async () => {
  answers.get_financial_results = () => ok(PNL); answers.get_location_business_config = () => ({ data: null, error: { message: 'x' } })
  await show(<ProyeccionSection locationId="local-1" />)
  expect(text()).toContain('No se pudo cargar la configuración'); expect(text()).not.toContain('Falta cargar')
})

it('las alertas tampoco usan valores de otro local', async () => {
  answers.get_financial_results = () => ok(PNL)
  await show(<AlertasSection locationId="local-1" />)
  expect(text()).toContain('La inversión total no está configurada para este local')
  expect(text()).toContain('El benchmark laboral no está configurado para este local')
})

it('un local sin cargas dice que todavía no cargó ventas, nunca "Carga al día"', async () => {
  await show(<EstadoNegocioSection locationId="local-1" />)
  expect(text()).toContain('Todavía no cargaste ventas'); expect(text()).not.toContain('Carga al día')
})

it('si las ventas no cargan, no dice que falten ni que esté al día', async () => {
  answers.get_ventas_mensuales = () => ({ data: null, error: { message: 'x' } })
  await show(<EstadoNegocioSection locationId="local-1" />)
  expect(text()).toContain('No se pudo cargar'); expect(text()).not.toMatch(/Carga al día|Todavía no cargaste/)
})

it('el primer mes de un local no se compara con meses que no tiene', async () => {
  answers.get_ventas_mensuales = () => ok([{ mes: '2026-10', ventas: 900_000, tickets: 30, comensales: 0 }])
  answers.get_ventas_periodo = ({ p_desde }) => ok([{ desde: p_desde, hasta: '2026-10-31', ...(p_desde === '2026-10-01' ? { ventas: 900_000, pedidos: 30 } : { ventas: 0, pedidos: 0 }), comensales: 0 }])
  await show(<EstadoNegocioSection locationId="local-1" />)
  expect(text()).toContain('30'); expect(text()).not.toMatch(/ritmo de pedidos|Vinieron|[↑↓]/)
})

it('El Pulso no compara el primer mes, y desde el segundo sí', async () => {
  const mes = (m: string, ventas: number) => ({ mes: m, ventas, tickets: 30, comensales: 10 })
  answers.get_ventas_mensuales = () => ok([mes('2026-10', 900_000)])
  await show(<ElPulsoSection locationId="local-1" />)
  expect(text()).toContain('30'); expect(text()).not.toContain('%')
  await act(async () => root.unmount()); root = createRoot(box)
  answers.get_ventas_mensuales = () => ok([mes('2026-10', 900_000), mes('2026-11', 990_000)])
  await show(<ElPulsoSection locationId="local-1" />)
  expect(text()).toContain('10.0%')
})

it.each([[undefined, ''], [4.5, '4.5'], [0, '0']])('las regalías del P&L salen del local (%s)', async (regalias, value) => {
  answers.get_location_business_config = () => config(regalias === undefined ? {} : { regalias_pct: regalias })
  await show(<PnlPage />)
  const label = [...box.querySelectorAll('label')].find(l => l.textContent === '% Regalías')!
  expect(label.parentElement!.querySelector('input')!.value).toBe(value)
})

it.each([['no cargó', { data: null, error: { message: 'x' } }], ['no las tiene', ok([])]])('si la configuración %s, no guarda el P&L sin las regalías', async (_, answer) => {
  answers.get_location_business_config = () => answer
  await show(<PnlPage />)
  const fill = (input: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const campo = (name: string) => [...box.querySelectorAll('label')].find(l => l.textContent === name)!.parentElement!.querySelector('input')!
  const guardar = () => [...box.querySelectorAll('button')].find(b => b.textContent?.includes('Confirmar y Guardar'))!
  await fill(box.querySelector('input[type=month]')!, '2026-10'); await fill(box.querySelector('input[type=number]')!, '1000')
  const neto = () => [...box.querySelectorAll('span')].find(s => s.textContent === 'Resultado Neto')!.parentElement!.textContent
  expect(neto()).toBe('Resultado Neto——')
  expect(text()).toContain('Si no pagás regalías, escribí 0.'); expect(guardar().disabled).toBe(true)
  await fill(campo('% Regalías'), '0'); expect(guardar().disabled).toBe(false); expect(neto()).toContain('1.000')
})
