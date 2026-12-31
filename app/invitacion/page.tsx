'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { inputClass, Loading, LoadError, PrimaryButton } from '@/components/plataforma/ui'
import { MIN_PASSWORD, type InvitationInfo } from '@/lib/invitations'
import { ROLE_LABELS } from '@/lib/role-labels'

const post = (url: string, body: object) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const DEAD = {
  usada: 'Este enlace ya se usó. Si ya creaste tu clave, ingresá con ella.',
  vencida: 'Este enlace venció. Pedile uno nuevo a quien te invitó.',
  no_existe: 'Este enlace no sirve. Revisá que esté completo, o pedí uno nuevo.',
}

/** Donde llega quien recibe un enlace de invitación. */
export default function InvitacionPage() {
  const [info, setInfo] = useState<InvitationInfo | 'cargando' | 'error' | 'listo'>('cargando')
  /** El código de la invitación que se está viendo. Se acepta esa, aunque cambie la dirección. */
  const [token, setToken] = useState('')

  const load = useCallback(() => {
    let cancelled = false
    const current = window.location.hash.slice(1)
    post('/api/invitacion', { token: current })
      .then(res => { if (!res.ok) throw new Error(); return res.json() })
      .then(data => { if (!cancelled) { setToken(current); setInfo(data) } }, () => { if (!cancelled) setInfo('error') })
    return () => { cancelled = true }
  }, [])
  /** Descarta la consulta en curso: vale solo la última. */
  const cancel = useRef(() => {})
  const restart = useCallback(() => { cancel.current(); setInfo('cargando'); cancel.current = load() }, [load])
  useEffect(() => {
    cancel.current = load()
    // Otro enlace abierto en esta misma pestaña: se empieza de nuevo con ese.
    window.addEventListener('hashchange', restart)
    return () => { cancel.current(); window.removeEventListener('hashchange', restart) }
  }, [load, restart])

  return (
    <main className="min-h-[100dvh] px-4 py-10" style={{ background: 'var(--color-bg-primary)' }}>
      <h1 className="mb-8 text-center text-xl font-semibold tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>
        FARO<span style={{ color: 'var(--color-accent-primary)' }}>PULSE</span>
      </h1>
      {info === 'cargando' ? <Loading />
        : info === 'error' ? <LoadError onRetry={restart}>No se pudo abrir la invitación. Revisá tu conexión.</LoadError>
        : info === 'listo' ? <Done>Listo, ya tenés acceso.</Done>
        : info.estado !== 'vigente' ? <Done>{DEAD[info.estado]}</Done>
        : <Accept key={token} token={token} info={info} onDone={() => { if (window.location.hash.slice(1) === token) setInfo('listo') }} />}
    </main>
  )
}

function Done({ children }: { children: string }) {
  return (
    <div className="text-center">
      <p role="status" className="mb-6 text-gray-200">{children}</p>
      {/* Recarga entera: el ingreso empieza sin nada de esta página. */}
      <a href="/login" className="inline-flex min-h-11 items-center rounded-lg bg-amber-500 px-5 font-medium text-gray-950 hover:bg-amber-400">Ingresar</a>
    </div>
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
      <a href="/forgot-password" target="_blank" rel="noopener" className="mt-3 inline-flex min-h-11 items-center text-sm text-gray-300 underline hover:text-white">Ya tengo cuenta y no recuerdo mi clave</a>
    </form>
  )
}
