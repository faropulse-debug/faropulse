'use client'

import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { getSupabase } from '@/lib/supabase'
import { closeSession } from '@/lib/session'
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
  const [step, setStep] = useState<Step>({ name: 'cargando' })
  const [attempt, setAttempt] = useState(0)
  /** Activar crea una clave: si React monta dos veces, se comparte la misma consulta. */
  const running = useRef<{ attempt: number; step: Promise<Step> } | null>(null)
  /** La cuenta con la que se abrió la pantalla. */
  const account = useRef<string | null>(null)
  const [notice, setNotice] = useState('')
  const inside = useRef(false)
  useEffect(() => { inside.current = step.name === 'adentro' }, [step])

  useEffect(() => {
    if (attempt < 0) return // se está yendo
    let cancelled = false
    if (running.current?.attempt !== attempt) running.current = { attempt, step: nextStep() }
    running.current.step
      .then(next => { if (!cancelled) setStep(next) })
      .catch(() => { if (!cancelled) setStep({ name: 'error' }) })
    return () => { cancelled = true }
  }, [attempt])

  const restart = useCallback((why = '') => { setNotice(why); setStep({ name: 'cargando' }); setAttempt(n => n + 1) }, [])

  // La sesión puede cerrarse o cambiar desde otra pestaña: lo que hay en pantalla se saca en
  // el momento, y se vuelve a preguntar todo.
  useEffect(() => {
    const { auth } = getSupabase()
    let left = false
    function leave() {
      if (left) return
      left = true
      setAttempt(-1)
      setStep({ name: 'cargando' })
      reloadAt('/plataforma') // proxy.ts decide a dónde va quien haya ahora
    }
    function follow(session: Session | null) {
      if (left) return
      if (!session || (account.current && account.current !== session.user.id)) { leave(); return }
      account.current = session.user.id
      if (inside.current && !hasDoubleCheck(session)) restart()
    }
    const { data: { subscription } } = auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      // Antes de tener sesión puede llegar un aviso vacío: no es un cierre.
      if (session || event === 'SIGNED_OUT') follow(session)
    })
    // Un cierre sin conexión no avisa a las otras pestañas: se mira al volver a esta.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      auth.getSession().then(({ data, error }: { data: { session: Session | null }; error: unknown }) => { if (!error) follow(data.session) }).catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => { left = true; subscription.unsubscribe(); document.removeEventListener('visibilitychange', onVisible) }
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

      {step.name === 'cargando' && <p role="status" className="text-center text-gray-400">Cargando...</p>}
      {step.name === 'error' && (
        <div role="alert" className="text-center">
          <p className="mb-4 text-gray-200">No se pudo cargar. Revisá tu conexión y probá de nuevo.</p>
          <button type="button" onClick={() => restart()} className="min-h-11 rounded-lg bg-amber-500 px-5 font-medium text-gray-950 hover:bg-amber-400">Reintentar</button>
        </div>
      )}
      {(step.name === 'activar' || step.name === 'codigo') && (
        <CodeForm key={step.factorId} step={step} notice={notice} onVerified={() => setStep({ name: 'adentro' })} onExpired={() => restart('Ese código QR ya no sirve, porque la activación se abrió de nuevo. Usá el que se muestra ahora.')} />
      )}
      {step.name === 'adentro' && <ClientStatus />}
    </main>
  )
}

interface CodeFormProps {
  step: Extract<Step, { name: 'activar' | 'codigo' }>
  /** Por qué se empezó de nuevo, si pasó. */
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
