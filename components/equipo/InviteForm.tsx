'use client'

import { useState, type FormEvent } from 'react'
import type { Link } from '@/components/plataforma/InvitationLink'
import { inputClass, PrimaryButton } from '@/components/plataforma/ui'
import { ROLE_LABELS } from '@/lib/role-labels'
import { getSupabase } from '@/lib/supabase'
import { TEAM_ROLES, teamError, type TeamOverview } from '@/lib/team'

/** Invitar a una persona, con un rol por local. */
export function InviteForm({ locales, onLink, onChanged }: { locales: TeamOverview['locales']; onLink: (link: Link | null) => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [roles, setRoles] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const access = locales.filter(l => roles[l.id]).map(l => ({ local: l.id, rol: roles[l.id] }))
    if (access.length === 0) { setError('Elegí un rol en al menos un local.'); return }
    setSending(true)
    setError('')
    let problem = 'No hubo respuesta. Fijate en la lista si la invitación se creó antes de repetir.'
    try {
      const { data, error } = await getSupabase().rpc('team_invite', { p_name: name, p_email: email, p_access: access })
      if (!error) {
        onLink({ token: data as string, name: name.trim() })
        setOpen(false); setName(''); setEmail(''); setRoles({})
        problem = ''
      } else if (error.code) problem = teamError(error)
    } catch { /* queda el aviso de que no hubo respuesta */ }
    setError(problem)
    setSending(false)
    onChanged()
  }

  if (!open) return <PrimaryButton type="button" onClick={() => { onLink(null); setOpen(true) }}>Invitar a una persona</PrimaryButton>
  return (
    <form onSubmit={submit} className="max-w-lg rounded-2xl border border-white/10 bg-white/[0.04] p-5">
      <label htmlFor="nombre" className="mb-1.5 block text-sm text-gray-300">Nombre</label>
      <input id="nombre" required maxLength={100} value={name} onChange={e => setName(e.target.value)} className={`${inputClass} mb-4`} />
      <label htmlFor="correo" className="mb-1.5 block text-sm text-gray-300">Correo</label>
      <input id="correo" type="email" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputClass} mb-4`} />
      <fieldset className="mb-4">
        <legend className="mb-1.5 text-sm text-gray-300">Qué rol va a tener en cada local</legend>
        {locales.map(l => (
          <div key={l.id} className="mb-2 flex items-center justify-between gap-3">
            <label htmlFor={`rol-${l.id}`} className="min-w-0 text-sm wrap-anywhere">{l.nombre}</label>
            <select id={`rol-${l.id}`} value={roles[l.id] ?? ''} onChange={e => setRoles(r => ({ ...r, [l.id]: e.target.value }))} className="min-h-11 shrink-0 rounded-lg border border-white/10 bg-gray-900 px-3 text-sm">
              <option value="">Sin acceso</option>
              {TEAM_ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </div>
        ))}
      </fieldset>
      {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
      <div className="flex gap-3">
        <PrimaryButton type="submit" disabled={sending}>{sending ? 'Creando...' : 'Crear invitación'}</PrimaryButton>
        <button type="button" disabled={sending} onClick={() => { setOpen(false); setError(''); setName(''); setEmail(''); setRoles({}) }} className="min-h-11 px-3 text-sm text-gray-300 hover:text-white">Cancelar</button>
      </div>
    </form>
  )
}
