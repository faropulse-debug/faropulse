'use client'

import { useState, type FormEvent } from 'react'
import { createPlatformClient, type PlatformClient } from '@/lib/platform-client'
import { inputClass, PrimaryButton } from '@/components/plataforma/ui'

const REJECTED = 'El correo o la clave no son correctos, o la cuenta no administra la plataforma.'
const FAILED = 'No se pudo ingresar. Revisá tu conexión y probá de nuevo.'

export function SignInForm({ notice, onSignedIn }: { notice: string; onSignedIn: (db: PlatformClient) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  /** El motivo por el que no entró, o nada si entró. */
  async function signIn(): Promise<string | null> {
    const db = createPlatformClient()
    const { data, error } = await db.auth.signInWithPassword({ email: email.trim(), password })
    if (error) return error.code === 'invalid_credentials' ? REJECTED : FAILED

    // Una cuenta común no sigue: activaría la doble verificación en su propia cuenta.
    let problem = FAILED
    try {
      const res = await fetch('/api/plataforma/acceso', { cache: 'no-store', headers: { Authorization: `Bearer ${data.session.access_token}` } })
      if (res.ok) {
        if ((await res.json()).plataforma === true) { onSignedIn(db); return null }
        problem = REJECTED
      }
    } catch { /* queda FAILED */ }
    void db.auth.signOut({ scope: 'local' }).catch(() => {})
    return problem
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    const problem = await signIn().catch(() => FAILED)
    if (problem === null) return
    setError(problem)
    setPassword('')
    setSending(false)
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 sm:p-8">
      <h2 className="mb-3 text-lg font-medium">Ingresá a la administración</h2>
      {notice && <p role="status" className="mb-4 text-sm text-amber-400">{notice}</p>}
      <label htmlFor="correo" className="mb-1.5 block text-sm text-gray-300">Correo</label>
      <input id="correo" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputClass} mb-4`} />
      <label htmlFor="clave" className="mb-1.5 block text-sm text-gray-300">Clave</label>
      <input id="clave" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} className={`${inputClass} mb-4`} />
      {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
      <PrimaryButton type="submit" disabled={sending} className="w-full">{sending ? 'Ingresando...' : 'Ingresar'}</PrimaryButton>
      <p className="mt-4 text-sm text-gray-400">Al cerrar o recargar esta pestaña vas a tener que ingresar de nuevo.</p>
    </form>
  )
}
