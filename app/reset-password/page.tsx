'use client'

import { useState, useEffect } from 'react'
import { getSupabase } from '@/lib/supabase'
import { closeSession } from '@/lib/session'
import type { Session } from '@supabase/supabase-js'
import { MIN_PASSWORD } from '@/lib/invitations'

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [link, setLink] = useState<'verificando' | 'listo' | 'invalido'>('verificando')

  useEffect(() => {
    // El enlace trae un código que la librería cambia por una sesión al iniciar, y lo saca de la
    // dirección solo si salió bien. No avisa que era una recuperación, así que se mira eso.
    let cancelled = false
    const code = () => new URLSearchParams(window.location.search).has('code')
    const arrived = code()
    getSupabase().auth.getSession()
      .then(({ data }: { data: { session: Session | null } }) => { if (!cancelled) setLink(arrived && data.session && !code() ? 'listo' : 'invalido') })
      .catch(() => { if (!cancelled) setLink('invalido') })
    return () => { cancelled = true }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (password !== confirm) {
      setError('Las contraseñas no coinciden.')
      return
    }
    if (password.length < MIN_PASSWORD) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`)
      return
    }

    setLoading(true)
    const { error } = await getSupabase().auth.updateUser({ password })

    if (error) {
      setError(error.message)
      setLoading(false)
    } else {
      await closeSession('/login?reset=success')
    }
  }

  if (link === 'invalido') {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-950 px-4">
        <div role="alert" className="max-w-sm text-center space-y-3">
          <p className="text-white">Este enlace no sirve o ya venció.</p>
          <p className="text-gray-400 text-sm">Pedí otro y abrilo en el mismo navegador donde lo pediste.</p>
          <a href="/forgot-password" className="inline-flex min-h-11 items-center text-amber-500 underline">Pedir otro enlace</a>
        </div>
      </main>
    )
  }

  if (link === 'verificando') {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-950">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-gray-400 text-sm">Verificando link...</p>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-950">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold text-white mb-2">🔦 FARO</h1>
          <p className="text-gray-400 text-lg">Nueva contraseña</p>
        </div>

        <form onSubmit={handleSubmit} className="bg-gray-900 rounded-2xl p-8 space-y-5">
          <div>
            <label className="block text-sm text-gray-400 mb-1.5">Nueva contraseña</label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              className="w-full bg-gray-800 text-white rounded-lg px-4 py-2.5 outline-none focus:ring-2 focus:ring-amber-500 placeholder-gray-600"
              placeholder={`Mínimo ${MIN_PASSWORD} caracteres`}
            />
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1.5">Confirmar contraseña</label>
            <input
              type="password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              required
              className="w-full bg-gray-800 text-white rounded-lg px-4 py-2.5 outline-none focus:ring-2 focus:ring-amber-500 placeholder-gray-600"
              placeholder="Repetí la contraseña"
            />
          </div>

          {error && <p className="text-red-400 text-sm">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-amber-500 hover:bg-amber-400 disabled:bg-amber-800 disabled:cursor-not-allowed text-gray-950 font-medium rounded-lg py-2.5 transition-colors"
          >
            {loading ? 'Guardando...' : 'Guardar nueva contraseña'}
          </button>
        </form>
      </div>
    </main>
  )
}
