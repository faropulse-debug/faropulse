import { NextRequest, NextResponse } from 'next/server'
import { createClient }              from '@supabase/supabase-js'
import { requireUser }               from '@/lib/api-auth'
import { logger }                    from '@/lib/logger'
import {
  LOCATION_EVENTS,
  MAX_ERROR_AGE_MS,
  MAX_FIRST_NUMBER_MS,
  USAGE_EVENTS,
  type UsageEvent,
} from '@/lib/usage-events'

/**
 * Registro de uso (S2-16). El usuario sale de la sesión, y el rol y el local de sus
 * memberships activas: del navegador solo se acepta qué pasó. La fecha la pone la base,
 * salvo en un error de sesión, que puede haber esperado en el navegador.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUser(req)
  if (auth instanceof Response) return auth

  let body: { event?: unknown; location_id?: unknown; detail?: unknown; ms?: unknown; at?: unknown; user?: unknown } | null
  try {
    body = await req.json()
  } catch {
    body = null
  }

  const event = body?.event
  if (typeof event !== 'string' || !Object.hasOwn(USAGE_EVENTS, event)) {
    return NextResponse.json({ error: 'Evento desconocido' }, { status: 400 })
  }

  const details: readonly string[] = USAGE_EVENTS[event as UsageEvent]
  const detail = details.length > 0 ? details.find(d => d === body?.detail) : null
  if (detail === undefined) {
    return NextResponse.json({ error: 'Detalle desconocido' }, { status: 400 })
  }

  // El usuario es siempre el de la sesión. Un error que ocurrió con otra persona espera la suya.
  if (event === 'error_sesion' && body?.user !== undefined && body.user !== auth.userId) {
    return NextResponse.json({ error: 'El error es de otra sesión' }, { status: 409 })
  }

  const ms = event === 'primer_numero' ? body?.ms ?? NaN : null
  if (ms !== null && !(Number.isInteger(ms) && (ms as number) >= 0 && (ms as number) <= MAX_FIRST_NUMBER_MS)) {
    return NextResponse.json({ error: 'Duración inválida' }, { status: 400 })
  }

  const at  = event === 'error_sesion' && Number.isInteger(body?.at) ? body?.at as number : null
  const age = at === null ? -1 : Date.now() - at
  const created_at = at !== null && age >= 0 && age <= MAX_ERROR_AGE_MS ? new Date(at).toISOString() : undefined

  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const { data: memberships, error: readError } = await db
      .from('memberships')
      .select('role, location_id')
      .eq('user_id', auth.userId)
      .eq('is_active', true)
    if (readError) throw new Error(readError.message)

    // Sin local en el pedido, vale el único que tenga.
    const membership = body?.location_id
      ? memberships.find(m => m.location_id === body.location_id)
      : memberships.length === 1 ? memberships[0] : undefined

    if (!membership?.location_id && LOCATION_EVENTS.includes(event as UsageEvent)) {
      return NextResponse.json({ error: 'Forbidden: no active membership for this location' }, { status: 403 })
    }

    // El navegador reenvía lo que no le consta que se registró: el mismo error no entra dos veces.
    if (created_at) {
      const { data: same, error: sameError } = await db
        .from('usage_events')
        .select('id')
        .match({ user_id: auth.userId, event, created_at })
        .limit(1)
      if (sameError) throw new Error(sameError.message)
      if (same.length > 0) return new NextResponse(null, { status: 204 })
    }

    const { error } = await db.from('usage_events').insert({
      user_id:     auth.userId,
      role:        membership?.role ?? null,
      location_id: membership?.location_id ?? null,
      event,
      detail,
      ms,
      ...(created_at && { created_at }),
    })
    if (error) throw new Error(error.message)
  } catch (err) {
    logger.error('[api/usage]', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'No se pudo registrar' }, { status: 503 })
  }

  return new NextResponse(null, { status: 204 })
}
