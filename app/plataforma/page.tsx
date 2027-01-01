'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { PlatformClient } from '@/lib/platform-client'
import { enrollDevice, listDevices, type Enrollment } from '@/lib/platform-mfa'
import { ClientStatus } from '@/components/plataforma/ClientStatus'
import { CodeForm } from '@/components/plataforma/CodeForm'
import { PasswordLinks } from '@/components/plataforma/PasswordLinks'
import { Devices } from '@/components/plataforma/Devices'
import { SignInForm } from '@/components/plataforma/SignInForm'
import { Loading, LoadError } from '@/components/plataforma/ui'

type Step =
  | { name: 'cargando' }
  | { name: 'error' }
  | { name: 'activar'; enrollment: Enrollment }
  | { name: 'codigo'; factorIds: string[] }
  | { name: 'adentro' }

/** Qué le falta a esta sesión para tener la doble verificación. */
async function nextStep(db: PlatformClient): Promise<Step> {
  const level = await db.auth.mfa.getAuthenticatorAssuranceLevel()
  if (level.error) throw level.error
  if (level.data.currentLevel === 'aal2') return { name: 'adentro' }
  const devices = await listDevices(db)
  if (devices.length > 0) return { name: 'codigo', factorIds: devices.map(d => d.id) }
  return { name: 'activar', enrollment: await enrollDevice(db) }
}

export default function PlataformaPage() {
  /** La sesión, que existe solo acá. Sin ella se ve el ingreso. */
  const [db, setDb] = useState<PlatformClient | null>(null)
  const [notice, setNotice] = useState('')
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (!db) return
    const { data: { subscription } } = db.auth.onAuthStateChange(event => {
      if (event !== 'SIGNED_OUT') return
      setNotice('Tu sesión terminó. Ingresá de nuevo.')
      setDb(null)
    })
    // El botón "atrás" puede devolver la página tal como estaba: se va sin nada en pantalla.
    const onPageHide = () => flushSync(() => setDb(null))
    window.addEventListener('pagehide', onPageHide)
    return () => {
      subscription.unsubscribe()
      window.removeEventListener('pagehide', onPageHide)
      void db.auth.stopAutoRefresh()
      void db.auth.signOut({ scope: 'local' }).catch(() => {})
    }
  }, [db])

  return (
    <main className="min-h-[100dvh] px-4 py-8 sm:px-8" style={{ background: 'var(--color-bg-primary)' }}>
      <header className="mx-auto mb-8 flex max-w-5xl items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>
          FAROPULSE <span style={{ color: 'var(--color-accent-primary)' }}>· Administración</span>
        </h1>
        {db && (
          <button type="button" onClick={() => { setNotice(''); setDb(null) }} className="min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 text-sm text-gray-300 hover:text-white">
            Cerrar sesión
          </button>
        )}
      </header>
      {db
        ? <Steps key={round} db={db} onRestart={() => setRound(n => n + 1)} />
        : <SignInForm notice={notice} onSignedIn={client => { setNotice(''); setDb(client) }} />}
    </main>
  )
}

function Steps({ db, onRestart }: { db: PlatformClient; onRestart: () => void }) {
  const [step, setStep] = useState<Step>({ name: 'cargando' })
  const [notice, setNotice] = useState('')
  /** Activar crea una clave: si React corre dos veces el efecto, se comparte la misma consulta. */
  const running = useRef<Promise<Step> | null>(null)

  const load = useCallback(() => {
    let cancelled = false
    running.current ??= nextStep(db)
    running.current.then(next => { if (!cancelled) setStep(next) }, () => { if (!cancelled) setStep({ name: 'error' }) })
    return () => { cancelled = true }
  }, [db])
  useEffect(load, [load])

  const again = (why = '') => { setNotice(why); setStep({ name: 'cargando' }); running.current = null; load() }

  switch (step.name) {
    case 'cargando': return <Loading />
    case 'error':    return <LoadError onRetry={() => again()}>No se pudo cargar. Revisá tu conexión y probá de nuevo.</LoadError>
    case 'activar':  return (
      <CodeForm
        key={step.enrollment.factorId} db={db} title="Activá la doble verificación" notice={notice}
        factorIds={[step.enrollment.factorId]} enrollment={step.enrollment} onVerified={() => setStep({ name: 'adentro' })}
        onExpired={() => again('Ese código QR ya no sirve, porque la activación se abrió de nuevo. Usá el que se muestra ahora.')}
      />
    )
    case 'codigo':   return <CodeForm db={db} title="Ingresá tu código" notice={notice} factorIds={step.factorIds} onVerified={() => setStep({ name: 'adentro' })} onExpired={() => again()} />
    case 'adentro':  return <div className="space-y-10"><ClientStatus db={db} /><PasswordLinks db={db} /><Devices db={db} onChanged={onRestart} /></div>
  }
}
