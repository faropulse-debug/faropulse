// La tarjeta "Recupero inversión": hasta cuándo llega el P&L, y cuándo no estima el plazo.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))
vi.mock('@/providers/DashboardDataProvider', () => ({ useDashboardDataCtx: () => ({ data: state.data, isLoading: false, isRefreshing: false }) }))
vi.mock('@/hooks/useBusinessConfig', () => ({ useBusinessConfig: () => ({ status: 'ready', config: { inversion_ars: { value: 1_000_000, unit: 'ARS' } } }) }))

import { AlertasSection } from '@/src/components/widgets/sections/AlertasSection'

let root: Root, container: HTMLElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-16T15:00:00Z') })
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers() })

async function card(results: Record<string, number>, salesFailed = false) {
  state.data = {
    financialResults: Object.entries(results).map(([periodo, monto]) => ({ periodo, categoria: 'x', concepto: 'RESULTADO_NETO', monto })),
    ventasPorDiaSemana: [], ventasMensuales: [], ventasFailed: { mensuales: salesFailed },
  }
  await act(async () => root.render(<AlertasSection locationId="l1" />))
  const title = [...container.querySelectorAll('span')].find(s => s.textContent === 'RECUPERO INVERSIÓN')!
  return { text: title.parentElement!.parentElement!.textContent!, color: title.style.color }
}
const GREEN = 'rgb(34, 197, 94)'

it('con todo cargado: porcentaje, hasta qué mes y plazo', async () => {
  const c = await card({ '2026-10': 100_000, '2026-11': 100_000 })
  expect(c.text).toContain('20.0% recuperado')
  expect(c.text).toContain('P&L cargado hasta noviembre de 2026.')
  expect(c.text).toContain('~8 meses')
  expect(c.color).toBe(GREEN)
})

it('si falta un mes cerrado: porcentaje, sin plazo', async () => {
  const c = await card({ '2026-08': 100_000, '2026-10': 100_000 })
  expect(c.text).toContain('20.0% recuperado')
  expect(c.text).toContain('P&L cargado hasta octubre de 2026.')
  expect(c.text).toContain('Falta cargar el P&L de septiembre de 2026 y noviembre de 2026.')
  expect(c.text).not.toMatch(/~\d|Al ritmo actual/)
})

it('con la inversión cubierta pero meses sin cargar, no lo da por cerrado', async () => {
  expect((await card({ '2026-09': 2_000_000 })).text).not.toContain('¡Inversión recuperada!')
})

it('con pérdida acumulada: ni verde ni "recuperado"', async () => {
  const c = await card({ '2026-10': 100_000, '2026-11': -400_000 })
  expect(c.text).toContain('pérdida de $300K')
  expect(c.text).not.toMatch(/recuperado|%|~\d/)
  expect(c.color).not.toBe(GREEN)
})

it('si no se pudieron leer las ventas, no estima el plazo', async () => {
  expect((await card({ '2026-10': 100_000, '2026-11': 100_000 }, true)).text).not.toContain('~')
})
