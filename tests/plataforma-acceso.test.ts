// SF-6: quién puede seguir a la doble verificación, y qué hace el servidor con /plataforma.
import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { getUser, admins, cookieUser } = vi.hoisted(() => ({ getUser: vi.fn(), admins: vi.fn(), cookieUser: vi.fn() }))
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser: cookieUser } }) }))
vi.mock('@supabase/supabase-js', () => {
  const chain: Record<string, unknown> = {}
  chain.select = chain.eq = () => chain
  chain.maybeSingle = admins
  return { createClient: () => ({ from: () => chain, auth: { getUser } }) }
})

import { GET } from '@/app/api/plataforma/acceso/route'
import { proxy } from '@/proxy'

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null })
  cookieUser.mockResolvedValue({ data: { user: null }, error: null })
})

const ask = async () => {
  const res = await GET(new NextRequest('http://localhost/api/plataforma/acceso', { headers: { authorization: 'Bearer t' } }))
  return [res.status, (await res.json()).plataforma]
}

it('dice si la cuenta administra la plataforma, y no lo inventa si no puede saberlo', async () => {
  admins.mockResolvedValueOnce({ data: { user_id: 'u1' }, error: null }); expect(await ask()).toEqual([200, true])
  admins.mockResolvedValueOnce({ data: null, error: null });              expect(await ask()).toEqual([200, false])
  admins.mockResolvedValueOnce({ data: null, error: { code: 'X' } });     expect(await ask()).toEqual([503, undefined])
  getUser.mockResolvedValue({ data: { user: null }, error: null });       expect(await ask()).toEqual([401, undefined])
})

it('la pantalla abre sin la sesión del navegador; lo que no es exactamente ella, no', async () => {
  expect((await proxy(new NextRequest('http://localhost/plataforma'))).headers.get('location')).toBeNull()
  expect(cookieUser).not.toHaveBeenCalled()
  for (const path of ['/plataforma/otra', '/plataformas', '/role-select']) {
    expect((await proxy(new NextRequest('http://localhost' + path))).headers.get('location')).toBe('http://localhost/login')
  }
})
