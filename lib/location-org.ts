import { NextResponse } from 'next/server'
import { buildSvcHeaders } from '@/src/lib/upload/pipeline/types'

/**
 * org_id of a location, read from `locations`.
 *
 * Write routes stamp their rows with this value. Whatever org_id the client sends
 * is ignored: requireMembership() authorizes a location, not an org, so the org
 * has to follow from that location. Call it after requireMembership().
 *
 * Returns the org_id, or a ready-to-return Response on failure.
 */
export async function getLocationOrgId(locationId: string): Promise<string | Response> {
  let detail: string
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/locations?id=eq.${encodeURIComponent(locationId)}&select=org_id`,
      { headers: buildSvcHeaders(process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''), cache: 'no-store' },
    )
    if (res.ok) {
      const rows = await res.json() as { org_id: string | null }[]
      if (rows[0]?.org_id) return rows[0].org_id
      detail = 'location without org'
    } else {
      detail = `HTTP ${res.status}`
    }
  } catch (err) {
    detail = err instanceof Error ? err.message : String(err)
  }

  console.error(`[location-org] location_id=${locationId}: ${detail}`)
  return NextResponse.json({ error: 'No se pudo determinar la organización del local' }, { status: 500 })
}
