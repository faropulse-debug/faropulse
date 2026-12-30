import { NextRequest, NextResponse } from 'next/server'
import type { PnLInputs } from '@/lib/pnl/formulas'
import { buildRows } from '@/lib/pnl/rows'
import { requireMembership } from '@/lib/api-auth'
import { WRITE_ROLES } from '@/lib/authz'
import { getLocationOrgId } from '@/lib/location-org'

export async function POST(req: NextRequest) {
  const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
  const SUPA_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!SUPA_URL || !SUPA_KEY) {
    console.error('[api/pnl] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
    return NextResponse.json({ error: 'Configuración de servidor incompleta' }, { status: 500 })
  }

  const SVC = {
    'Content-Type': 'application/json',
    'apikey':       SUPA_KEY,
    'Prefer':       'return=minimal',
  }

  const location_id = req.nextUrl.searchParams.get('location_id')
  if (!location_id) {
    return NextResponse.json({ error: 'Falta location_id (query param)' }, { status: 400 })
  }

  const authResult = await requireMembership(req, location_id, { roles: WRITE_ROLES })
  if (authResult instanceof Response) return authResult

  try {
    const body = await req.json() as {
      periodo: string
      inputs:  PnLInputs
    }

    const { periodo, inputs } = body

    if (!periodo || !inputs) {
      return NextResponse.json({ error: 'Faltan campos requeridos: periodo, inputs' }, { status: 400 })
    }
    if (!/^\d{4}-\d{2}$/.test(periodo)) {
      return NextResponse.json({ error: 'Formato de periodo inválido (esperado YYYY-MM)' }, { status: 400 })
    }

    const orgId = await getLocationOrgId(location_id)
    if (orgId instanceof Response) return orgId

    const rows = buildRows(inputs, orgId, location_id, periodo)

    // Idempotente: DELETE then INSERT
    console.log(`[api/pnl] DELETE financial_results periodo=${periodo} location_id=${location_id}`)
    const delRes = await fetch(
      `${SUPA_URL}/rest/v1/financial_results?location_id=eq.${location_id}&periodo=eq.${periodo}`,
      { method: 'DELETE', headers: SVC },
    )
    if (!delRes.ok) {
      const text = await delRes.text()
      throw new Error(`DELETE falló status=${delRes.status}: ${text}`)
    }

    console.log(`[api/pnl] INSERT financial_results rows=${rows.length}`)
    const insRes = await fetch(`${SUPA_URL}/rest/v1/financial_results`, {
      method:  'POST',
      headers: SVC,
      body:    JSON.stringify(rows),
    })
    if (!insRes.ok) {
      const text = await insRes.text()
      throw new Error(`INSERT falló status=${insRes.status}: ${text}`)
    }

    return NextResponse.json({ success: true, rowsInserted: rows.length, periodo })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[api/pnl] error:', msg)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
