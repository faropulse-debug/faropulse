import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Supabase mocks ────────────────────────────────────────────────────────────
// createServerClient → session check (auth.getUser)
// createClient       → DB membership check with service role

const { memChain, mockGetUser, mockMembershipSingle, mockCreateClient, mockCreateServerClient } =
  vi.hoisted(() => {
    const mockGetUser          = vi.fn()
    const mockMembershipSingle = vi.fn()

    const memChain: Record<string, unknown> = {}
    memChain['select'] = vi.fn(() => memChain)
    memChain['eq']     = vi.fn(() => memChain)
    memChain['limit']  = mockMembershipSingle

    const mockCreateClient = vi.fn(() => ({
      from: vi.fn((table: string) => {
        if (table === 'memberships') return memChain
        throw new Error(`Unexpected table in middleware test: ${table}`)
      }),
    }))

    const mockCreateServerClient = vi.fn(() => ({
      auth: { getUser: mockGetUser },
    }))

    return { memChain, mockGetUser, mockMembershipSingle, mockCreateClient, mockCreateServerClient }
  })

vi.mock('@supabase/supabase-js', () => ({ createClient: mockCreateClient }))
vi.mock('@supabase/ssr',          () => ({ createServerClient: mockCreateServerClient }))

// ── Env setup ─────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL',      'https://test.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY',     'test-svc-key')
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeReq(pathname: string, cookies: Record<string, string> = {}) {
  const cookieHeader = Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
  const headers: HeadersInit = cookieHeader ? { cookie: cookieHeader } : {}
  return new NextRequest(`http://localhost${pathname}`, { method: 'GET', headers })
}

// ── Tests ─────────────────────────────────────────────────────────────────────

const LOC = 'bbbbbbbb-0000-0000-0000-000000000001'

function signedIn() {
  mockGetUser.mockResolvedValue({ data: { user: { id: 'user-abc' } }, error: null })
}

function expectRoleSelect(res: Response) {
  expect(res.status).toBe(307)
  expect(new URL(res.headers.get('location')!).pathname).toBe('/role-select')
}

describe('proxy — role resolved from the DB for the active location', () => {
  it('1. no active membership in faro_location → redirect /role-select + clear both cookies', async () => {
    signedIn()
    mockMembershipSingle.mockResolvedValue({ data: [], error: null })

    const { proxy } = await import('@/proxy')
    const res = await proxy(makeReq('/dashboard/owner/overview', { faro_role: 'owner', faro_location: LOC }))

    expectRoleSelect(res)
    expect(mockCreateClient).toHaveBeenCalled()
    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toMatch(/faro_role=;/)
    expect(setCookie).toMatch(/faro_location=;/)
    expect(setCookie).toMatch(/[Mm]ax-[Aa]ge=0/)
  })

  it('2. active membership with an allowed role → passes through, queried by user + location', async () => {
    signedIn()
    mockMembershipSingle.mockResolvedValue({ data: [{ role: 'owner' }], error: null })

    const { proxy } = await import('@/proxy')
    const res = await proxy(makeReq('/dashboard/pnl', { faro_role: 'owner', faro_location: LOC }))

    expect(res.status).toBe(200)
    expect(memChain['eq']).toHaveBeenCalledWith('user_id', 'user-abc')
    expect(memChain['eq']).toHaveBeenCalledWith('location_id', LOC)
    expect(memChain['eq']).toHaveBeenCalledWith('is_active', true)
  })

  it('3. the DB role decides, not faro_role', async () => {
    signedIn()
    const { proxy } = await import('@/proxy')

    mockMembershipSingle.mockResolvedValue({ data: [{ role: 'encargado' }], error: null })
    expectRoleSelect(await proxy(makeReq('/dashboard/pnl', { faro_role: 'owner', faro_location: LOC })))

    mockMembershipSingle.mockResolvedValue({ data: [{ role: 'owner' }], error: null })
    const res = await proxy(makeReq('/dashboard/pnl', { faro_role: 'encargado', faro_location: LOC }))
    expect(res.status).toBe(200)
  })

  it.each([
    ['missing',   {}],
    ['malformed', { faro_location: 'no-es-un-uuid' }],
    ['with a suffix', { faro_location: `${LOC}x` }],
  ])('4. faro_location %s → redirect, no DB call', async (_label, extra) => {
    signedIn()
    const { proxy } = await import('@/proxy')
    const res = await proxy(makeReq('/dashboard/owner/overview', { faro_role: 'owner', ...extra }))

    expectRoleSelect(res)
    expect(mockCreateClient).not.toHaveBeenCalled()
  })

  it('5. transient DB error → unchanged: passes only if the role hint fits the path', async () => {
    signedIn()
    mockMembershipSingle.mockResolvedValue({ data: null, error: { message: 'timeout' } })
    const { proxy } = await import('@/proxy')

    const ok = await proxy(makeReq('/dashboard/pnl', { faro_role: 'owner', faro_location: LOC }))
    expect(ok.status).toBe(200)

    expectRoleSelect(await proxy(makeReq('/dashboard/pnl', { faro_role: 'staff', faro_location: LOC })))
    expectRoleSelect(await proxy(makeReq('/dashboard/pnl', { faro_location: LOC })))
  })

  it('6. /role-select never redirects to itself, with or without cookies', async () => {
    signedIn()
    const { proxy } = await import('@/proxy')
    expect((await proxy(makeReq('/role-select'))).status).toBe(200)
    expect((await proxy(makeReq('/role-select', { faro_location: 'x' }))).status).toBe(200)
  })

  it('7. no session on /dashboard/owner → redirect /login, no DB call', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null })

    const { proxy } = await import('@/proxy')
    const res = await proxy(makeReq('/dashboard/owner/overview'))

    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toContain('/login')
    expect(mockCreateClient).not.toHaveBeenCalled()
  })
})
