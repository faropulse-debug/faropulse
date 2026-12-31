// Recuperar la clave, con el cliente real de Supabase. Lo simulado es el servidor.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@/lib/env', () => ({ env: { supabaseUrl: 'https://prueba.supabase.co', supabaseAnonKey: 'anon' } }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
let root: Root, box: HTMLElement
async function abrir(search: string, status: number) {
  vi.resetModules()
  window.history.replaceState(null, '', `/reset-password${search}`)
  document.cookie = `sb-prueba-auth-token-code-verifier=base64-${b64('verificador/PASSWORD_RECOVERY')}; path=/`
  const exp = Math.floor(Date.now() / 1000) + 3600
  const session = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: 'u', exp })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: 'u' } }
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(status === 200 ? session : { code: 'flow_state_expired', msg: 'x' }), { status })))
  const { default: Page } = await import('@/app/reset-password/page')
  box = document.body.appendChild(document.createElement('div')); root = createRoot(box)
  await act(async () => root.render(<Page />))
  await act(async () => { for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 0)) })
}
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); document.cookie = 'sb-prueba-auth-token=; max-age=0; path=/'; vi.unstubAllGlobals() })

it('un enlace bueno muestra el formulario', async () => {
  await abrir('?code=abc', 200)
  expect(box.querySelectorAll('input[type="password"]')).toHaveLength(2)
})
it.each([['vencido', '?code=abc', 400], ['con error', '?error=access_denied&error_code=otp_expired', 200], ['sin código', '', 200]])(
  'un enlace %s lo dice y ofrece pedir otro', async (_, search, status) => {
    await abrir(search, status)
    expect(box.querySelector('input')).toBeNull()
    expect(box.querySelector('a[href="/forgot-password"]')).not.toBeNull()
  })
