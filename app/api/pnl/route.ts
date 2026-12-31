import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import type { PnLInputs } from '@/lib/pnl/formulas'
import { pnlRows } from '@/lib/pnl/rows'
import { requireMembership } from '@/lib/api-auth'
import { WRITE_ROLES } from '@/lib/authz'

export async function POST(req: NextRequest) {
  const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
  const SUPA_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!SUPA_URL || !SUPA_KEY) {
    console.error('[api/pnl] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
    return NextResponse.json({ error: 'Configuración de servidor incompleta' }, { status: 500 })
  }

  const location_id = req.nextUrl.searchParams.get('location_id')
  if (!location_id) {
    return NextResponse.json({ error: 'Falta location_id (query param)' }, { status: 400 })
  }

  const authResult = await requireMembership(req, location_id, { roles: WRITE_ROLES })
  if (authResult instanceof Response) return authResult

  try {
    const { periodo, inputs } = await req.json() as { periodo: string; inputs: PnLInputs }

    if (!periodo || !inputs) {
      return NextResponse.json({ error: 'Faltan campos requeridos: periodo, inputs' }, { status: 400 })
    }
    if (!/^\d{4}-\d{2}$/.test(periodo)) {
      return NextResponse.json({ error: 'Formato de periodo inválido (esperado YYYY-MM)' }, { status: 400 })
    }

    // save_pnl reemplaza el mes y anota quién lo cargó, en una sola transacción.
    const { data, error } = await createClient(SUPA_URL, SUPA_KEY).rpc('save_pnl', {
      p_location_id: location_id,
      p_periodo:     periodo,
      p_rows:        pnlRows(inputs),
      p_actor:       authResult.userId,
    })
    if (error) throw new Error(error.message)

    return NextResponse.json({ success: true, rowsInserted: data, periodo })
  } catch (err: unknown) {
    console.error('[api/pnl] error:', err instanceof Error ? err.message : String(err))
    return NextResponse.json({ error: 'No se pudo guardar el P&L. Lo que estaba cargado no cambió.' }, { status: 500 })
  }
}
