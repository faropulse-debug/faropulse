'use client'

import { useEffect, useState } from 'react'
import type { PlatformClient } from '@/lib/platform-client'
import { enrollDevice, listDevices, type Device, type Enrollment } from '@/lib/platform-mfa'
import { CodeForm } from '@/components/plataforma/CodeForm'
import { Loading, LoadError, PrimaryButton } from '@/components/plataforma/ui'

const linkClass = 'min-h-11 px-3 text-sm text-gray-300 underline hover:text-white disabled:opacity-50'

/** Los celulares que sirven para entrar. Con dos, perder uno no deja afuera. */
export function Devices({ db, onChanged }: { db: PlatformClient; onChanged: () => void }) {
  const [devices, setDevices] = useState<Device[] | 'cargando' | 'error'>('cargando')
  const [adding, setAdding] = useState<{ enrollment: Enrollment; notice: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    listDevices(db).then(d => { if (!cancelled) setDevices(d) }, () => { if (!cancelled) setDevices('error') })
    return () => { cancelled = true }
  }, [db, attempt])

  const reload = () => { setDevices('cargando'); setAttempt(n => n + 1) }

  async function run(action: () => Promise<void>, problem: string) {
    setBusy(true)
    setError('')
    await action().catch(() => setError(problem))
    setBusy(false)
  }
  const add = (notice = '') => run(async () => setAdding({ enrollment: await enrollDevice(db), notice }), 'No se pudo preparar el dispositivo. Probá de nuevo.')
  const remove = (id: string) => run(async () => {
    const { error } = await db.auth.mfa.unenroll({ factorId: id })
    if (error) throw error
    // Si era el que se usó para entrar, la doble verificación se pierde y hay que repetirla.
    await db.auth.refreshSession()
    onChanged()
  }, 'No se pudo quitar el dispositivo. Probá de nuevo.')

  if (devices === 'cargando') return <Loading />
  if (devices === 'error') return <LoadError onRetry={reload}>No se pudieron cargar tus dispositivos.</LoadError>
  if (adding) {
    return (
      <div className="text-center">
        <div className="text-left">
          <CodeForm
            key={adding.enrollment.factorId} db={db} title="Sumá otro dispositivo" notice={adding.notice}
            factorIds={[adding.enrollment.factorId]} enrollment={adding.enrollment}
            onVerified={() => { setAdding(null); reload() }}
            onExpired={() => { setAdding(null); void add('Ese código QR ya no sirve. Usá el que se muestra ahora.') }}
          />
        </div>
        <button type="button" onClick={() => setAdding(null)} className={linkClass}>Cancelar</button>
      </div>
    )
  }

  return (
    <section className="mx-auto max-w-5xl" aria-labelledby="dispositivos">
      <h2 id="dispositivos" className="mb-4 text-lg font-medium">Dispositivos para entrar</h2>
      {devices.length < 2 && (
        <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5">
          <p className="mb-4 text-sm text-gray-200">Tenés un solo dispositivo. Si lo perdés, no vas a poder entrar. Sumá otro celular o computadora y guardalo en un lugar distinto.</p>
          <PrimaryButton type="button" disabled={busy} onClick={() => void add()}>Sumar un dispositivo de respaldo</PrimaryButton>
        </div>
      )}
      <ul className="space-y-2">
        {devices.map(d => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-5 py-2 text-sm">
            <span>{d.name} · desde el {new Date(d.addedAt).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}</span>
            {/* El último no se quita: la cuenta quedaría sin doble verificación. */}
            {devices.length > 1 && (removing === d.id ? (
              <span className="flex items-center">
                ¿Quitarlo?
                <button type="button" disabled={busy} onClick={() => void remove(d.id)} className={linkClass}>Sí, quitar</button>
                <button type="button" disabled={busy} onClick={() => setRemoving(null)} className={linkClass}>No</button>
              </span>
            ) : <button type="button" onClick={() => setRemoving(d.id)} className={linkClass}>Quitar</button>)}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
    </section>
  )
}
