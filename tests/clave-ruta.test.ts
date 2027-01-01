// @vitest-environment node
// SF-17: qué pasa con el enlace según cómo termine el cambio de clave. Lo simulado es Supabase.
import type { NextRequest } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'

const rpc = vi.fn(), updateUserById = vi.fn()
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc, auth: { admin: { updateUserById } } }) }))
import { POST } from '@/app/api/clave/cambiar/route'

const TOKEN = 'a'.repeat(64)
let answers: Record<string, { data?: unknown; error: { code: string } | null }>
const llamadas = () => rpc.mock.calls.map(c => c[0])
async function cambiar(extra: object = {}) {
  const res = await POST(new Request('http://localhost/', { method: 'POST', body: JSON.stringify({ token: TOKEN, correo: 'eva@demo.test', password: 'clave-nueva', ...extra }) }) as NextRequest)
  return { status: res.status, error: (await res.json()).error as string | undefined }
}
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  answers = { password_link_info: { data: { estado: 'vigente', correo: 'eva@demo.test' }, error: null }, use_password_link: { data: 'u1', error: null }, release_password_link: { error: null }, end_user_sessions: { error: null } }
  rpc.mockReset().mockImplementation(async (name: string) => answers[name])
  updateUserById.mockReset().mockResolvedValue({ error: null })
})

it('gasta el enlace, cambia la clave de esa cuenta y cierra sus sesiones, en ese orden', async () => {
  expect((await cambiar()).status).toBe(200)
  expect(updateUserById).toHaveBeenCalledWith('u1', { password: 'clave-nueva' })
  expect(llamadas()).toEqual(['password_link_info', 'use_password_link', 'end_user_sessions'])
  const [, uso, cierre] = rpc.mock.invocationCallOrder, [clave] = updateUserById.mock.invocationCallOrder
  expect([uso, clave, cierre]).toEqual([uso, clave, cierre].sort((a, b) => a - b))
})

it('un correo equivocado o una clave corta no gastan el enlace', async () => {
  expect((await cambiar({ correo: 'otro@demo.test' })).status).toBe(403)
  expect((await cambiar({ password: 'corta' })).status).toBe(400)
  expect(llamadas()).not.toContain('use_password_link')
})

it('si la clave se rechaza, el enlace vuelve a servir y las sesiones siguen', async () => {
  updateUserById.mockResolvedValue({ error: { status: 422, code: 'weak_password' } })
  expect(await cambiar()).toEqual({ status: 400, error: 'Esa clave es muy fácil de adivinar. Elegí otra.' })
  expect(llamadas()).toEqual(['password_link_info', 'use_password_link', 'release_password_link'])
})

it('si además no se pudo devolver el enlace, no dice que se reintente', async () => {
  updateUserById.mockResolvedValue({ error: { status: 422, code: 'weak_password' } })
  answers.release_password_link = { error: { code: 'X' } }
  expect((await cambiar()).error).toContain('este enlace ya no sirve')
})

it.each([undefined, 0, 500, 504])('sin saber cómo terminó (%s), el enlace queda gastado y se cierran las sesiones', async status => {
  updateUserById.mockResolvedValue({ error: { status, code: 'x' } })
  const res = await cambiar()
  expect(res.status).toBe(503); expect(res.error).toContain('Probá ingresar con la clave nueva')
  expect(llamadas()).toEqual(['password_link_info', 'use_password_link', 'end_user_sessions'])
})

it('si no se confirma el cierre de sesiones, lo dice', async () => {
  answers.end_user_sessions = { error: { code: 'X' } }
  const res = await cambiar()
  expect(res.status).toBe(500); expect(res.error).toContain('Tu clave ya cambió')
})

it('un enlace que otro pedido usó recién no cambia nada', async () => {
  answers.use_password_link = { error: { code: 'P0001' } }
  expect((await cambiar()).status).toBe(410); expect(updateUserById).not.toHaveBeenCalled()
})
