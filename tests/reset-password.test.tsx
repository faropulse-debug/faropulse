// Recuperar la clave, con el cliente real de Supabase. Lo simulado es el servidor.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

const closeSession = vi.hoisted(() => vi.fn())
vi.mock('@/lib/session', () => ({ closeSession }))
vi.mock('@/lib/env', () => ({ env: { supabaseUrl: 'https://prueba.supabase.co', supabaseAnonKey: 'anon' } }))
// Un cliente nuevo por prueba, como al abrir la página: createBrowserClient reusa siempre el primero.
vi.mock('@supabase/ssr', async original => {
  const real = await original<typeof import('@supabase/ssr')>()
  return { ...real, createBrowserClient: (url: string, key: string, options: object) => real.createBrowserClient(url, key, { ...options, isSingleton: false }) }
})
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
let root: Root, box: HTMLElement
/** De quién es la cuenta a la que se le cambió la clave. */
let changed: string[]
const sessionOf = (sub: string) => {
  const exp = Math.floor(Date.now() / 1000) + 3600
  return { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub, exp })}.${b64('x')}`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: sub } }
}
async function abrir(search: string, status: number, antes = false) {
  vi.resetModules()
  window.history.replaceState(null, '', `/reset-password${search}`)
  document.cookie = `sb-prueba-auth-token-code-verifier=base64-${b64('verificador/PASSWORD_RECOVERY')}; path=/`
  changed = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (String(url).includes('/user')) {
      const { sub } = JSON.parse(atob(new Headers(init.headers).get('authorization')!.split('.')[1]))
      if (init.method === 'PUT') changed.push(sub)
      return new Response(JSON.stringify({ id: sub }), { status: 200 })
    }
    return new Response(JSON.stringify(status === 200 ? sessionOf('cuenta-a') : { code: 'flow_state_expired', msg: 'x' }), { status })
  }))
  if (antes) await (await import('@/lib/supabase')).getSupabase().auth.getSession()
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

it('guarda la clave de la cuenta del enlace, aunque en otra pestaña se haya entrado con otra', async () => {
  await abrir('?code=abc', 200)
  const { getSupabase } = await import('@/lib/supabase')
  await act(async () => { await getSupabase().auth.setSession(sessionOf('cuenta-b')) })
  expect((await getSupabase().auth.getSession()).data.session!.user.id).toBe('cuenta-b')
  await act(async () => {
    for (const input of box.querySelectorAll('input')) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'clave-nueva')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
  })
  await act(async () => { box.querySelector('button')!.click(); for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 0)) })
  expect(changed).toEqual(['cuenta-a'])
  expect(closeSession).toHaveBeenCalled()
})

it('sirve aunque el enlace se haya canjeado antes de abrirse la pantalla', async () => {
  await abrir('?code=abc', 200, true)
  expect(window.location.search).toBe('')
  expect(box.querySelectorAll('input[type="password"]')).toHaveLength(2)
})
