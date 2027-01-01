'use client'

import { useState, type FormEvent } from 'react'
import { LinkDone, LinkPage } from '@/components/LinkPage'
import { inputClass, Loading, LoadError, PrimaryButton } from '@/components/plataforma/ui'
import { post, useLinkInfo } from '@/hooks/useLinkInfo'
import { MIN_PASSWORD } from '@/lib/invitations'
import type { PasswordLinkInfo } from '@/lib/password-links'

const DEAD = {
  usada: 'Este enlace ya se usó. Si cambiaste tu clave, ingresá con la nueva.',
  vencida: 'Este enlace venció. Pedile uno nuevo a FaroPulse.',
  no_existe: 'Este enlace no sirve. Revisá que esté completo, o pedile uno nuevo a FaroPulse.',
}

/** SF-17 · Donde llega quien recibe un enlace para elegir otra clave. */
export default function ClavePage() {
  const { info, token, restart, finish } = useLinkInfo<PasswordLinkInfo>('/api/clave')
  return (
    <LinkPage>
      {info === 'cargando' ? <Loading />
        : info === 'error' ? <LoadError onRetry={restart}>No se pudo abrir el enlace. Revisá tu conexión.</LoadError>
        : info === 'listo' ? <LinkDone>Listo, tu clave cambió. Ingresá con la nueva.</LinkDone>
        : info.estado !== 'vigente' ? <LinkDone>{DEAD[info.estado]}</LinkDone>
        : <NewPassword key={token} token={token} onDone={finish} />}
    </LinkPage>
  )
}

function NewPassword({ token, onDone }: { token: string; onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password !== repeat) { setError('Las dos claves no son iguales.'); return }
    setSending(true)
    setError('')
    try {
      const res = await post('/api/clave/cambiar', { token, correo: email, password })
      if (res.ok) { onDone(); return }
      setError((await res.json()).error)
    } catch {
      setError('No hubo respuesta. Probá ingresar con la clave nueva. Si no funciona, intentá de nuevo.')
    }
    setSending(false)
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 sm:p-8">
      <h2 className="mb-2 text-lg font-medium">Elegí una clave nueva</h2>
      <p className="mb-5 text-sm text-gray-300">Al cambiarla se cierran las sesiones que tengas abiertas.</p>
      <label htmlFor="correo" className="mb-1.5 block text-sm text-gray-300">Tu correo</label>
      <input id="correo" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputClass} mb-4`} />
      <label htmlFor="clave" className="mb-1.5 block text-sm text-gray-300">{`Clave nueva, de al menos ${MIN_PASSWORD} caracteres`}</label>
      <input id="clave" type="password" required autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} className={`${inputClass} mb-4`} />
      <label htmlFor="repetir" className="mb-1.5 block text-sm text-gray-300">Repetila</label>
      <input id="repetir" type="password" required autoComplete="new-password" value={repeat} onChange={e => setRepeat(e.target.value)} className={`${inputClass} mb-4`} />
      {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
      <PrimaryButton type="submit" disabled={sending} className="w-full">{sending ? 'Un momento...' : 'Cambiar mi clave'}</PrimaryButton>
    </form>
  )
}
