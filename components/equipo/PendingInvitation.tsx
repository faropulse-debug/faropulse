'use client'

import { useState, type FormEvent } from 'react'
import type { Link } from '@/components/plataforma/InvitationLink'
import { inputClass, PrimaryButton } from '@/components/plataforma/ui'
import { getSupabase } from '@/lib/supabase'
import { teamError, type TeamInvitation } from '@/lib/team'

/** Una invitación sin usar: se puede generar otro enlace, con el correo corregido, o cancelarla. */
export function PendingInvitation({ row, access, onLink, onChanged }: { row: TeamInvitation; access: string; onLink: (link: Link | null) => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState(row.correo)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function run(action: 'team_renew_invitation' | 'team_cancel_invitation', args: object) {
    setSending(true)
    setError('')
    // El enlace a la vista podría ser el que esto deja sin efecto.
    onLink(null)
    let problem = 'No hubo respuesta. Actualizá la lista antes de repetir.'
    try {
      const { data, error } = await getSupabase().rpc(action, { p_invitation_id: row.id, ...args })
      if (!error) {
        problem = ''
        setOpen(false)
        if (action === 'team_renew_invitation') onLink({ token: data as string, name: row.nombre })
      } else if (error.code) problem = teamError(error)
    } catch { /* queda el aviso */ }
    setError(problem)
    setSending(false)
    onChanged()
  }
  const renew = (e: FormEvent) => { e.preventDefault(); void run('team_renew_invitation', { p_email: email }) }

  return (
    <li className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm">
      <p className="font-medium">{row.nombre} <span className="font-normal text-gray-400 wrap-anywhere">{row.correo}</span></p>
      <p className="mt-1 text-gray-300">{access}</p>
      <p className="mt-1 text-amber-400">{row.vencida ? 'El enlace venció.' : 'Todavía no aceptó.'}</p>
      {error && <p role="alert" className="mt-2 text-red-400">{error}</p>}
      {!open ? (
        <div className="flex flex-wrap gap-4">
          <button type="button" disabled={sending} onClick={() => setOpen(true)} className="min-h-11 text-gray-300 underline hover:text-white">Generar otro enlace</button>
          <button type="button" disabled={sending} onClick={() => void run('team_cancel_invitation', {})} className="min-h-11 text-gray-300 underline hover:text-white">Cancelar invitación</button>
        </div>
      ) : (
        <form onSubmit={renew} className="mt-2 max-w-md">
          <label htmlFor={`correo-${row.id}`} className="mb-1.5 block text-gray-300">Correo</label>
          <input id={`correo-${row.id}`} type="email" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputClass} mb-3`} />
          <div className="flex gap-3">
            <PrimaryButton type="submit" disabled={sending}>{sending ? 'Generando...' : 'Generar enlace'}</PrimaryButton>
            <button type="button" disabled={sending} onClick={() => { setOpen(false); setEmail(row.correo); setError('') }} className="min-h-11 px-3 text-gray-300 hover:text-white">Volver</button>
          </div>
          <p className="mt-2 text-gray-400">El enlace anterior deja de servir.</p>
        </form>
      )}
    </li>
  )
}
