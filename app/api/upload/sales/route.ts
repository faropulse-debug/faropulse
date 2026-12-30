import { NextRequest, NextResponse } from 'next/server'
import { requireMembership } from '@/lib/api-auth'
import { WRITE_ROLES } from '@/lib/authz'
import { getLocationOrgId } from '@/lib/location-org'
import { getContract } from '@/src/lib/upload/contracts/registry'
import { runUploadPipeline } from '@/src/lib/upload/pipeline/runPipeline'

export async function POST(req: NextRequest) {
  const supaUrl    = process.env.NEXT_PUBLIC_SUPABASE_URL  ?? ''
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''

  const locationId = req.nextUrl.searchParams.get('location_id')
  if (!locationId) {
    return NextResponse.json({ error: 'Falta location_id (query param)' }, { status: 400 })
  }

  const authResult = await requireMembership(req, locationId, { roles: WRITE_ROLES })
  if (authResult instanceof Response) return authResult
  const { userId } = authResult

  const form  = await req.formData()
  const file  = form.get('ventas') as File | null

  if (!file) {
    return NextResponse.json({ error: 'Se requiere al menos un archivo (ventas o items)' }, { status: 400 })
  }

  const orgId = await getLocationOrgId(locationId)
  if (orgId instanceof Response) return orgId

  const contract = getContract('maxirest-sales')!
  const dryRun   = req.nextUrl?.searchParams?.get('dry_run') === 'true'

  const r = await runUploadPipeline(contract, file, orgId, locationId, supaUrl, serviceKey, { dryRun, actorUserId: userId })

  // Compat: frontend reads result.documents; pipeline returns result.sales
  if (r.body.sales) r.body.documents = r.body.sales

  return NextResponse.json(r.body, { status: r.httpStatus })
}
