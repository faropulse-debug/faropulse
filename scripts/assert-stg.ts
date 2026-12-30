const STG_REF = 'egjxyskqhnmuqwkrbshu'
const STG_HOST = `${STG_REF}.supabase.co`

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

/** Compara protocolo y host completos: el ref en otra parte de la URL no cuenta. */
export function isStagingUrl(raw: string | undefined): boolean {
  const url = parseUrl(raw ?? '')
  return url !== null && url.protocol === 'https:' && url.host === STG_HOST
}

export function assertStagingEnvironment(): void {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL

  if (!isStagingUrl(raw)) {
    // Solo el host: la URL completa podría traer credenciales o parámetros.
    const detected = raw ? (parseUrl(raw)?.host || 'invalid-url') : 'missing-url'
    console.error(`[GUARDRAIL ERROR] Environment is NOT Staging! Detected host: "${detected}". Execution aborted.`)
    process.exit(1)
  }

  console.log(`[GUARDRAIL OK] Staging environment verified (project-ref: ${STG_REF}).`)
}

// Auto-run only if executed directly via CLI
if (typeof require !== 'undefined' && require.main === module) {
  assertStagingEnvironment()
}
