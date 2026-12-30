// @vitest-environment node
// El org_id de lo que se escribe sale del local autorizado, no del pedido.
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'

vi.mock('@/lib/api-auth', () => ({
  requireMembership: vi.fn(async () => ({ userId: 'user-1' })),
}))
vi.mock('@/lib/feature-flags', () => ({ CUCINAGO_INTEGRATION_ENABLED: true }))
vi.mock('@/lib/pos-config', () => ({
  getCucinaGoConfig: async () => ({ baseUrl: 'https://pos.test', empresa: 'e', suca: 's' }),
}))

import { POST as pnl } from '@/app/api/pnl/route'
import { POST as contract } from '@/app/api/upload/[contract_id]/route'
import { POST as cucinago } from '@/app/api/upload/cucinago/route'
import { POST as financial } from '@/app/api/upload/financial/route'
import { POST as items } from '@/app/api/upload/items/route'
import { POST as sales } from '@/app/api/upload/sales/route'

const LOCATION = 'loc-a'
const ORG = 'org-a'
const ORG_B = 'org-tenant-b'

type Row = Record<string, unknown>
let written: { table: string; rows: Row[] }[]
let locationAnswer: () => Response

function xlsx(rows: unknown[][]): File {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Hoja')
  return new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'archivo.xlsx')
}
const VENTAS = () => xlsx([
  ['Sucursal', 'Numero', 'Fecha', 'Fecha Caja', 'Total', 'Comensales', 'Tipo Documento', 'Tipo Zona', 'Punto Venta', 'Zona', 'Camarero', 'Hora'],
  ['Casa', '1001', '2026-01-02', '2026-01-02', '100', '2', 'Factura B', 'SALON', '1', 'SALON', 'QA', '13:00'],
])
const ITEMS = () => xlsx([
  ['Sucursal', 'Numero', 'Descripcion', 'Cantidad', 'Precio Total', 'Fecha Caja', 'Familia'],
  ['Casa', '1001', 'Coca Cola', '1', '250', '2026-01-02', 'BEBIDAS'],
])
const PNL = () => xlsx([['concepto', 'Ene-26'], ['ALQUILER', '100']])

function url(path: string) {
  return `http://localhost/api/${path}?location_id=${LOCATION}`
}
function formRequest(path: string, field: string, file: File, orgId?: string) {
  const body = new FormData()
  body.append(field, file)
  if (orgId) body.append('org_id', orgId)
  return new NextRequest(url(path), { method: 'POST', body })
}
function jsonRequest(path: string, body: Row, orgId?: string) {
  return new NextRequest(url(path), {
    method: 'POST',
    body: JSON.stringify(orgId ? { ...body, org_id: orgId } : body),
  })
}

const PNL_INPUTS = new Proxy({}, { get: () => 1, ownKeys: () => [] })
const pnlRequest = (orgId?: string) => {
  const req = jsonRequest('pnl', {}, orgId)
  // buildRows usa todos los campos de PnLInputs: alcanza con que sean números.
  vi.spyOn(req, 'json').mockResolvedValue({ periodo: '2026-01', inputs: PNL_INPUTS, ...(orgId && { org_id: orgId }) })
  return req
}

const ROUTES: [string, string, (orgId?: string) => Promise<Response>][] = [
  ['/api/pnl', 'financial_results', org => pnl(pnlRequest(org))],
  ['/api/upload/financial', 'financial_results', org => financial(formRequest('upload/financial', 'financial', PNL(), org))],
  ['/api/upload/sales', 'sales_documents', org => sales(formRequest('upload/sales', 'ventas', VENTAS(), org))],
  ['/api/upload/items', 'sales_items', org => items(formRequest('upload/items', 'items', ITEMS(), org))],
  ['/api/upload/[contract_id]', 'sales_documents', org => contract(
    formRequest('upload/maxirest-sales', 'sales', VENTAS(), org),
    { params: Promise.resolve({ contract_id: 'maxirest-sales' }) },
  )],
  ['/api/upload/cucinago', 'sales_documents', org => cucinago(
    jsonRequest('upload/cucinago', { from: '2026-01-01', to: '2026-01-02' }, org),
  )],
]

describe('org_id sale del local autorizado', () => {
  beforeEach(() => {
    written = []
    locationAnswer = () => Response.json([{ org_id: ORG }])
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
      const target = new URL(String(input))
      const method = init?.method ?? 'GET'
      if (target.host === 'pos.test') {
        return Response.json({ items: [{ id: 'P1', fecha: '2026-01-02', precio_total: 10 }], hasMore: false })
      }
      const table = target.pathname.replace('/rest/v1/', '')
      if (table === 'locations') {
        expect(target.searchParams.get('id')).toBe(`eq.${LOCATION}`)
        return locationAnswer()
      }
      if (method !== 'POST') return Response.json([])
      const body = JSON.parse(String(init?.body))
      if (table === 'rpc/commit_upload') {
        written.push({ table: body.p_table, rows: body.p_rows })
        return Response.json({ deleted: 0, inserted: body.p_rows.length })
      }
      if (table !== 'data_freshness') written.push({ table, rows: [body].flat() })
      return Response.json([{ id: 'x', event_id: 'e1' }], { status: 201 })
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  describe.each(ROUTES)('%s', (_route, table, post) => {
    it.each([
      ['mandando el org_id de Tenant B', ORG_B],
      ['sin mandar org_id', undefined],
    ])('%s, todas las filas quedan con el org del local', async (_name, orgId) => {
      const res = await post(orgId)
      expect(res.status).toBe(200)
      expect(written.map(w => w.table)).toContain(table)
      const rows = written.flatMap(w => w.rows)
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) expect(row).toMatchObject({ org_id: ORG, location_id: LOCATION })
    })

    it.each([
      ['la consulta falla', () => new Response('', { status: 503 })],
      ['el local no existe', () => Response.json([])],
    ])('si %s, responde 500 y no escribe nada', async (_name, reply) => {
      locationAnswer = reply
      const res = await post(ORG_B)
      expect(res.status).toBe(500)
      expect(written).toEqual([])
    })
  })
})
