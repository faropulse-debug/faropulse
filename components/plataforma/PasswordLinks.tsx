'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { PersonalLink } from '@/components/plataforma/InvitationLink'
import { inputClass, PrimaryButton } from '@/components/plataforma/ui'
import type { PlatformClient } from '@/lib/platform-client'

interface Created { token: string; nombre: string; correo: string; locales: string }
/** Una fila de platform_password_links(). */
interface LinkRow { id: string; fecha: string; persona: string; correo: string | null; quien: string | null; estado: 'usado' | 'vencido' | 'vigente' }

const STATE = { usado: 'Ya lo usó', vencido: 'No sirve más', vigente: 'Todavía no lo usó' }
const when = (value: string) => new Date(value).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })

/** SF-17 · Un enlace para quien olvidó su clave, y el registro de los que se generaron. */
export function PasswordLinks({ db }: { db: PlatformClient }) {
  const [email, setEmail] = useState('')
  const [created, setCreated] = useState<Created | null>(null)
  const [rows, setRows] = useState<LinkRow[] | 'cargando' | 'error'>('cargando')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    db.rpc('platform_password_links').then(
      ({ data, error }) => { if (!cancelled) setRows(error ? 'error' : data as LinkRow[]) },
      () => { if (!cancelled) setRows('error') })
    return () => { cancelled = true }
  }, [attempt, db])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    // Si se pierde la respuesta, el enlace a la vista pudo haber dejado de servir.
    setCreated(null)
    let problem = 'No se pudo generar el enlace. Probá de nuevo.'
    try {
      const { data, error } = await db.rpc('platform_create_password_link', { p_email: email })
      if (!error) { setCreated(data as Created); setEmail(''); problem = '' }
      else if (error.code === 'P0001') problem = error.message
    } catch { /* queda el aviso */ }
    setError(problem)
    setSending(false)
    setAttempt(n => n + 1)
  }

  return (
    <section className="mx-auto max-w-5xl" aria-labelledby="claves">
      <h2 id="claves" className="mb-2 text-lg font-medium">Claves olvidadas</h2>
      <p className="mb-4 text-sm text-gray-400">Generá un enlace para que la persona elija otra clave. Antes confirmá que quien te lo pide es esa persona.</p>
      {created && (
        <div className="mb-4">
          <p className="mb-2 text-sm wrap-anywhere">{created.nombre} · {created.correo} · {created.locales || 'Sin locales'}</p>
          <PersonalLink key={created.token} url={`${window.location.origin}/clave#${created.token}`} name={created.nombre} label="Enlace para la clave" lasts="24 horas" intro="con este enlace elegís otra clave para FaroPulse" />
        </div>
      )}
      <form onSubmit={submit} className="max-w-md">
        <label htmlFor="correo-clave" className="mb-1.5 block text-sm text-gray-300">Correo con el que ingresa</label>
        <input id="correo-clave" type="email" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputClass} mb-3`} />
        {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
        <PrimaryButton type="submit" disabled={sending}>{sending ? 'Generando...' : 'Generar enlace de clave'}</PrimaryButton>
      </form>
      {rows === 'error' ? <p role="alert" className="mt-4 text-sm text-gray-300">No se pudieron cargar los últimos enlaces.</p>
        : rows !== 'cargando' && rows.length > 0 && (
          <ul aria-label="Últimos enlaces de clave" className="mt-6 space-y-3 text-sm">
            {rows.map(r => (
              <li key={r.id} className="border-t border-white/10 pt-3">
                <p className="wrap-anywhere">{r.persona} {r.correo && r.correo !== r.persona && <span className="text-gray-400">{r.correo}</span>}</p>
                <p className="text-gray-300">{STATE[r.estado]}</p>
                <p className="text-gray-400 wrap-anywhere">{when(r.fecha)} · Lo generó {r.quien ?? 'una cuenta borrada'}</p>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
