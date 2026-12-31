'use client'

import { useState, type FormEvent } from 'react'
import type { PlatformClient } from '@/lib/platform-client'
import { checkCode, type Enrollment } from '@/lib/platform-mfa'
import { inputClass, PrimaryButton } from '@/components/plataforma/ui'

interface CodeFormProps {
  db: PlatformClient
  title: string
  factorIds: string[]
  /** Si es un dispositivo nuevo, lo que hay que escanear. */
  enrollment?: Enrollment
  notice?: string
  onVerified: () => void
  /** El dispositivo ya no existe: hay que empezar de nuevo. */
  onExpired: () => void
}

export function CodeForm({ db, title, factorIds, enrollment, notice, onVerified, onExpired }: CodeFormProps) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    const result = await checkCode(db, factorIds, code).catch(() => 'error' as const)
    if (result === 'ok') { onVerified(); return }
    if (result === 'vencido') { onExpired(); return }
    setError(result === 'incorrecto'
      ? 'El código no es correcto o ya venció. Probá con el que muestra ahora la aplicación.'
      : 'No se pudo comprobar el código. Probá de nuevo.')
    setCode('')
    setSending(false)
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 sm:p-8">
      <h2 className="mb-3 text-lg font-medium">{title}</h2>
      {notice && <p role="status" className="mb-4 text-sm text-amber-400">{notice}</p>}
      {enrollment ? (
        <>
          <p className="mb-4 text-sm text-gray-300">
            Escaneá este código con una aplicación de autenticación, como Google Authenticator. Después escribí el número de 6 dígitos que muestra.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- es un data: que arma Supabase, no un archivo */}
          <img src={enrollment.qr} alt="Código QR para la aplicación de autenticación" width={200} height={200} className="mx-auto mb-4 rounded-lg bg-white p-2" />
          <details className="mb-5 text-sm text-gray-300">
            <summary className="cursor-pointer py-2">No puedo escanearlo</summary>
            <p className="mt-1">Cargá esta clave a mano:</p>
            <code className="mt-1 block select-all break-all rounded bg-black/40 p-2">{enrollment.secret}</code>
          </details>
        </>
      ) : (
        <p className="mb-4 text-sm text-gray-300">Abrí la aplicación de autenticación y escribí el número de 6 dígitos de FaroPulse. Sirve el de cualquiera de tus dispositivos.</p>
      )}
      <label htmlFor="codigo" className="mb-1.5 block text-sm text-gray-300">Código</label>
      <input
        id="codigo" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric" autoComplete="one-time-code" autoFocus required
        className={`${inputClass} mb-4 text-center text-xl tracking-[0.4em]`}
      />
      {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
      <PrimaryButton type="submit" disabled={sending || code.length !== 6} className="w-full">
        {sending ? 'Comprobando...' : enrollment ? 'Activar' : 'Continuar'}
      </PrimaryButton>
    </form>
  )
}
