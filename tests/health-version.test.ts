import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from '../app/api/health/route'

describe('/api/health informa la versión publicada', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  async function responder(sha?: string) {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://ejemplo.supabase.co')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'x')
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', sha)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
    return (await GET()).json()
  }

  it('la de Vercel, y null si no la conoce: el control diario lo toma como falla', async () => {
    expect(await responder('abc')).toEqual({ status: 'ok', version: 'abc' })
    expect(await responder()).toEqual({ status: 'ok', version: null })
  })
})
