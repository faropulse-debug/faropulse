'use client'

import { useState, type FormEvent } from 'react'
import type { Link } from '@/components/plataforma/InvitationLink'
import { inputClass, PrimaryButton } from '@/components/plataforma/ui'
import type { PlatformClient } from '@/lib/platform-client'

/** Una fila de platform_pending_owners(). */
export interface PendingOwnerRow { invitation_id: string; org_id: string; nombre: string; correo: string; vence: string; locales: string }

/** El dueño todavía no aceptó: se puede generar otro enlace, con el correo corregido si estaba mal. */
export function PendingOwner({ db, row, onLink, onChanged }: { db: PlatformClient; row: PendingOwnerRow; onLink: (link: Link | null) => void; onChanged: () => void }) {
  const [email, setEmail] = useState(row.correo)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [expired] = useState(() => new Date(row.vence).getTime() <= Date.now())

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    // Si se pierde la respuesta, el enlace a la vista pudo haber dejado de servir.
    onLink(null)
    let problem = 'No se pudo generar el enlace. Probá de nuevo.'
    try {
      const { data, error } = await db.rpc('platform_renew_owner_link', { p_invitation_id: row.invitation_id, p_email: email })
      if (!error) { onLink({ token: data as string, name: row.nombre }); setOpen(false); problem = ''; onChanged() }
      else if (error.code === 'P0001') problem = error.message
    } catch { /* queda el aviso */ }
    setError(problem)
    setSending(false)
  }

  async function cancel() {
    setSending(true)
    setError('')
    onLink(null)
    let problem = 'No se pudo confirmar. Mirá la lista antes de repetir.'
    try {
      const { error } = await db.rpc('platform_cancel_owner_invitation', { p_invitation_id: row.invitation_id })
      if (!error) problem = ''
      else if (error.code === 'P0001') problem = error.message
    } catch { /* queda el aviso */ }
    setError(problem)
    setSending(false)
    onChanged()
  }

  return (
    <div className="mb-3 text-sm">
      <p className="text-amber-400">{row.nombre} todavía no aceptó la invitación para {row.locales}{expired ? ', y el enlace venció' : ''}.</p>
      {!open ? (
        <>
          <div className="flex flex-wrap gap-4">
            <button type="button" disabled={sending} onClick={() => setOpen(true)} className="min-h-11 text-gray-300 underline hover:text-white">Generar otro enlace</button>
            <button type="button" disabled={sending} onClick={() => void cancel()} className="min-h-11 text-gray-300 underline hover:text-white">Cancelar invitación</button>
          </div>
          {error && <p role="alert" className="text-red-400">{error}</p>}
        </>
      ) : (
        <form onSubmit={submit} className="mt-2 max-w-md">
          <label htmlFor={`correo-${row.invitation_id}`} className="mb-1.5 block text-gray-300">Correo del dueño</label>
          <input id={`correo-${row.invitation_id}`} type="email" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputClass} mb-3`} />
          {error && <p role="alert" className="mb-3 text-red-400">{error}</p>}
          <div className="flex gap-3">
            <PrimaryButton type="submit" disabled={sending}>{sending ? 'Generando...' : 'Generar enlace'}</PrimaryButton>
            <button type="button" disabled={sending} onClick={() => { setOpen(false); setEmail(row.correo); setError('') }} className="min-h-11 px-3 text-gray-300 hover:text-white">Volver</button>
          </div>
          <p className="mt-2 text-gray-400">El enlace anterior deja de servir.</p>
        </form>
      )}
    </div>
  )
}
