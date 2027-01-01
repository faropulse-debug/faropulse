'use client'

import { useState, type FormEvent } from 'react'
import { LinkDone, LinkPage } from '@/components/LinkPage'
import { inputClass, Loading, LoadError, PrimaryButton } from '@/components/plataforma/ui'
import { post, useLinkInfo } from '@/hooks/useLinkInfo'
import { MIN_PASSWORD, type InvitationInfo } from '@/lib/invitations'
import { ROLE_LABELS } from '@/lib/role-labels'

const DEAD = {
  usada: 'Este enlace ya se usó. Si ya creaste tu clave, ingresá con ella.',
  vencida: 'Este enlace venció. Pedile uno nuevo a quien te invitó.',
  no_existe: 'Este enlace no sirve. Revisá que esté completo, o pedí uno nuevo.',
}

/** Donde llega quien recibe un enlace de invitación. */
export default function InvitacionPage() {
  const { info, token, restart } = useLinkInfo<InvitationInfo>('/api/invitacion')
  /** El código recién aceptado. */
  const [done, setDone] = useState('')
  return (
    <LinkPage>
      {info === 'cargando' ? <Loading />
        : info === 'error' ? <LoadError onRetry={restart}>No se pudo abrir la invitación. Revisá tu conexión.</LoadError>
        : done === token && token ? <LinkDone>Listo, ya tenés acceso.</LinkDone>
        : info.estado !== 'vigente' ? <LinkDone>{DEAD[info.estado]}</LinkDone>
        : <Accept key={token} token={token} info={info} onDone={() => setDone(token)} />}
    </LinkPage>
  )
}

function Accept({ token, info, onDone }: { token: string; info: Extract<InvitationInfo, { estado: 'vigente' }>; onDone: () => void }) {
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
      const res = await post('/api/invitacion/aceptar', { token, correo: email, password })
      if (res.ok) { onDone(); return }
      setError((await res.json()).error)
    } catch {
      setError('No se pudo completar. Revisá tu conexión y probá de nuevo.')
    }
    setSending(false)
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 sm:p-8">
      <h2 className="mb-2 text-lg font-medium">Hola, {info.nombre}</h2>
      <p className="mb-3 text-sm text-gray-300">Te invitaron a {info.cliente}:</p>
      <ul className="mb-5 space-y-1 text-sm">
        {info.locales.map(l => <li key={l.nombre}><span className="text-amber-400">{l.nombre}</span> · {ROLE_LABELS[l.rol]}</li>)}
      </ul>
      <label htmlFor="correo" className="mb-1.5 block text-sm text-gray-300">Tu correo</label>
      <input id="correo" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputClass} mb-4`} />
      <label htmlFor="clave" className="mb-1.5 block text-sm text-gray-300">{`Elegí tu clave, de al menos ${MIN_PASSWORD} caracteres. Si ya usás FaroPulse, escribí la de siempre`}</label>
      <input id="clave" type="password" required autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} className={`${inputClass} mb-4`} />
      <label htmlFor="repetir" className="mb-1.5 block text-sm text-gray-300">Repetila</label>
      <input id="repetir" type="password" required autoComplete="new-password" value={repeat} onChange={e => setRepeat(e.target.value)} className={`${inputClass} mb-4`} />
      {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
      <PrimaryButton type="submit" disabled={sending} className="w-full">{sending ? 'Un momento...' : 'Aceptar invitación'}</PrimaryButton>
      <p className="mt-3 text-sm text-gray-400">¿Ya tenés cuenta y no recordás tu clave? Escribile a FaroPulse antes de aceptar.</p>
    </form>
  )
}
