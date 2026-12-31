'use client'

import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { getSupabase } from '@/lib/supabase'
import { closeSession, SESSION_CLOSED_KEY } from '@/lib/session'
import { reloadAt } from '@/lib/navigate'
import { ClientStatus } from '@/components/plataforma/ClientStatus'

type Step =
  | { name: 'cargando' }
  | { name: 'error' }
  | { name: 'activar'; factorId: string; qr: string; secret: string }
  | { name: 'codigo'; factorId: string }
  | { name: 'adentro' }

/** El nivel que dice el token. Solo decide qué se muestra: los datos los protege la base. */
function hasDoubleCheck(session: Session): boolean {
  try {
    return JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal === 'aal2'
  } catch {
    return false
  }
}

/** Qué le falta a esta sesión para tener la doble verificación. */
async function nextStep(): Promise<Step> {
  const { mfa } = getSupabase().auth
  const level = await mfa.getAuthenticatorAssuranceLevel()
  if (level.error) throw level.error
  if (level.data.currentLevel === 'aal2') return { name: 'adentro' }

  const factors = await mfa.listFactors()
  if (factors.error) throw factors.error
  const ready = factors.data.totp[0]
  if (ready) return { name: 'codigo', factorId: ready.id }

  // Un intento anterior sin terminar no muestra otra vez su clave: se empieza de nuevo.
  for (const factor of factors.data.all) {
    const { error } = await mfa.unenroll({ factorId: factor.id })
    if (error) throw error
  }
  const { data, error } = await mfa.enroll({ factorType: 'totp', issuer: 'FaroPulse', friendlyName: 'Administrador' })
  if (error) throw error
  return { name: 'activar', factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret }
}

export default function PlataformaPage() {
  /** Cada vuelta arma los pasos de cero; `null` es que la sesión se fue y no se muestra nada. */
  const [visit, setVisit] = useState<{ id: number; notice: string } | null>({ id: 0, notice: '' })
  const inside = useRef(false)
  const restart = useCallback((notice = '') => {
    inside.current = false
    setVisit(now => now && { id: now.id + 1, notice })
  }, [])
  const onInside = useCallback(() => { inside.current = true }, [])

  // La sesión puede cerrarse o cambiar desde otra ventana: se desarma lo que hay en pantalla en
  // el momento, y con eso las respuestas que falten llegar ya no tienen dónde mostrarse.
  useEffect(() => {
    const { auth } = getSupabase()
    let account: string | null = null
    let left = false
    function leave() {
      if (left) return
      left = true
      setVisit(null)
      reloadAt('/plataforma') // proxy.ts decide a dónde va quien haya ahora
    }
    function follow(session: Session | null) {
      if (left) return
      if (!session || (account && account !== session.user.id)) { leave(); return }
      account = session.user.id
      if (inside.current && !hasDoubleCheck(session)) restart()
    }
    const { data: { subscription } } = auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      // Antes de tener sesión puede llegar un aviso vacío: no es un cierre.
      if (session || event === 'SIGNED_OUT') follow(session)
    })
    // Si el servidor no confirmó el cierre, Supabase no avisa: avisa closeSession().
    const onStorage = (e: StorageEvent) => { if (e.key === SESSION_CLOSED_KEY) leave() }
    // Y si la sesión se fue sin ningún aviso, se nota al volver a esta ventana.
    const check = () => {
      if (document.visibilityState !== 'visible') return
      auth.getSession().then(({ data, error }: { data: { session: Session | null }; error: unknown }) => { if (!error) follow(data.session) }).catch(() => {})
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      left = true
      subscription.unsubscribe()
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [restart])

  return (
    <main className="min-h-[100dvh] px-4 py-8 sm:px-8" style={{ background: 'var(--color-bg-primary)' }}>
      <header className="mx-auto mb-8 flex max-w-5xl items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>
          FAROPULSE <span style={{ color: 'var(--color-accent-primary)' }}>· Administración</span>
        </h1>
        <button type="button" onClick={() => closeSession()} className="min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 text-sm text-gray-300 hover:text-white">
          Cerrar sesión
        </button>
      </header>
      {visit ? <Steps key={visit.id} notice={visit.notice} onInside={onInside} onRestart={restart} /> : <Loading />}
    </main>
  )
}

const Loading = () => <p role="status" className="text-center text-gray-400">Cargando...</p>

interface StepsProps {
  /** Por qué se empezó de nuevo, si pasó. */
  notice: string
  onInside: () => void
  onRestart: (notice?: string) => void
}

function Steps({ notice, onInside, onRestart }: StepsProps) {
  const [step, setStep] = useState<Step>({ name: 'cargando' })
  /** Activar crea una clave: si React corre dos veces el efecto, se comparte la misma consulta. */
  const running = useRef<Promise<Step> | null>(null)
  /** Falso cuando esto ya no está en pantalla: lo que llegue después se ignora. */
  const live = useRef(false)

  const show = useCallback((next: Step) => {
    if (!live.current) return
    if (next.name === 'adentro') onInside()
    setStep(next)
  }, [onInside])

  useEffect(() => {
    live.current = true
    running.current ??= nextStep()
    running.current.then(show, () => show({ name: 'error' }))
    return () => { live.current = false }
  }, [show])

  if (step.name === 'cargando') return <Loading />
  if (step.name === 'error') {
    return (
      <div role="alert" className="text-center">
        <p className="mb-4 text-gray-200">No se pudo cargar. Revisá tu conexión y probá de nuevo.</p>
        <button type="button" onClick={() => onRestart()} className="min-h-11 rounded-lg bg-amber-500 px-5 font-medium text-gray-950 hover:bg-amber-400">Reintentar</button>
      </div>
    )
  }
  if (step.name === 'adentro') return <ClientStatus />
  return (
    <CodeForm
      step={step} notice={notice} onVerified={() => show({ name: 'adentro' })}
      onExpired={() => { if (live.current) onRestart('Ese código QR ya no sirve, porque la activación se abrió de nuevo. Usá el que se muestra ahora.') }}
    />
  )
}

interface CodeFormProps {
  step: Extract<Step, { name: 'activar' | 'codigo' }>
  notice: string
  onVerified: () => void
  onExpired: () => void
}

function CodeForm({ step, notice, onVerified, onExpired }: CodeFormProps) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    try {
      const { error } = await getSupabase().auth.mfa.challengeAndVerify({ factorId: step.factorId, code })
      if (!error) { onVerified(); return }
      if (error.code === 'mfa_factor_not_found') { onExpired(); return }
      setError(error.code === 'mfa_verification_failed'
        ? 'El código no es correcto o ya venció. Probá con el que muestra ahora la aplicación.'
        : 'No se pudo comprobar el código. Probá de nuevo.')
    } catch {
      setError('No se pudo comprobar el código. Probá de nuevo.')
    }
    setCode('')
    setSending(false)
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 sm:p-8">
      <h2 className="mb-3 text-lg font-medium">{step.name === 'activar' ? 'Activá la doble verificación' : 'Ingresá tu código'}</h2>
      {notice && <p role="status" className="mb-4 text-sm text-amber-400">{notice}</p>}
      {step.name === 'activar' ? (
        <>
          <p className="mb-4 text-sm text-gray-300">
            Escaneá este código con una aplicación de autenticación de tu celular, como Google Authenticator. Después escribí el número de 6 dígitos que muestra.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- es un data: que arma Supabase, no un archivo */}
          <img src={step.qr} alt="Código QR para la aplicación de autenticación" width={200} height={200} className="mx-auto mb-4 rounded-lg bg-white p-2" />
          <details className="mb-5 text-sm text-gray-300">
            <summary className="cursor-pointer py-2">No puedo escanearlo</summary>
            <p className="mt-1">Cargá esta clave a mano:</p>
            <code className="mt-1 block select-all break-all rounded bg-black/40 p-2">{step.secret}</code>
          </details>
        </>
      ) : (
        <p className="mb-4 text-sm text-gray-300">Abrí la aplicación de autenticación de tu celular y escribí el número de 6 dígitos de FaroPulse.</p>
      )}
      <label htmlFor="codigo" className="mb-1.5 block text-sm text-gray-300">Código</label>
      <input
        id="codigo" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric" autoComplete="one-time-code" autoFocus required aria-describedby={error ? 'codigo-error' : undefined}
        className="mb-4 w-full rounded-lg border border-white/10 bg-black/30 px-4 py-3 text-center text-xl tracking-[0.4em] outline-none focus:ring-2 focus:ring-amber-500"
      />
      {error && <p id="codigo-error" role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
      <button type="submit" disabled={sending || code.length !== 6} className="min-h-11 w-full rounded-lg bg-amber-500 font-medium text-gray-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50">
        {sending ? 'Comprobando...' : step.name === 'activar' ? 'Activar' : 'Ingresar'}
      </button>
    </form>
  )
}
