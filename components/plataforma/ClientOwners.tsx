'use client'

import { useState, type FormEvent } from 'react'
import type { Link } from '@/components/plataforma/InvitationLink'
import { inputClass, PrimaryButton } from '@/components/plataforma/ui'
import type { PlatformClient } from '@/lib/platform-client'

/** Una fila de platform_owners(): una persona dueña de un local. */
export interface OwnerRow { org_id: string; location_id: string; user_id: string; nombre: string; correo: string }

/** Los dueños de un local. Quitar al único lo rechaza la base. */
export function LocationOwners({ db, place, owners, onChanged }: { db: PlatformClient; place: string; owners: OwnerRow[]; onChanged: () => void }) {
  const [asking, setAsking] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function remove(row: OwnerRow) {
    setSending(true)
    setError('')
    let problem = 'No se pudo confirmar. Mirá la lista antes de repetir.'
    try {
      const { error } = await db.rpc('platform_remove_owner', { p_location_id: row.location_id, p_user_id: row.user_id })
      if (!error) problem = ''
      else if (error.code === 'P0001') problem = error.message
    } catch { /* queda el aviso */ }
    setError(problem)
    setAsking(null)
    setSending(false)
    onChanged()
  }

  return (
    <div className="mt-2 text-sm">
      {owners.length === 0 && <p className="text-amber-400">Sin dueño todavía.</p>}
      {owners.map(o => (
        <div key={o.user_id} className="flex flex-wrap items-center gap-x-4">
          <span className="wrap-anywhere">Dueño: {o.nombre} <span className="text-gray-400">{o.correo}</span></span>
          {asking !== o.user_id
            ? <button type="button" disabled={sending} onClick={() => { setError(''); setAsking(o.user_id) }} aria-label={`Quitar a ${o.nombre} de ${place}`} className="min-h-11 text-gray-300 underline hover:text-white">Quitar</button>
            : <>
              <button type="button" disabled={sending} onClick={() => void remove(o)} className="min-h-11 text-red-400 underline hover:text-red-300">{sending ? 'Quitando...' : 'Sí, quitar'}</button>
              <button type="button" disabled={sending} onClick={() => setAsking(null)} className="min-h-11 text-gray-300 hover:text-white">Volver</button>
            </>}
        </div>
      ))}
      {error && <p role="alert" className="text-red-400">{error}</p>}
    </div>
  )
}

/** Sumar otro dueño, en los locales que se elijan. */
export function AddOwner({ db, orgId, places, onLink, onChanged }: { db: PlatformClient; orgId: string; places: { id: string; name: string }[]; onLink: (link: Link | null) => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const close = () => { setOpen(false); setName(''); setEmail(''); setChosen([]); setError('') }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (chosen.length === 0) { setError('Elegí al menos un local.'); return }
    setSending(true)
    setError('')
    let problem = 'No hubo respuesta. Fijate en la lista si la invitación se creó antes de repetir.'
    try {
      const { data, error } = await db.rpc('platform_invite_owner', { p_org_id: orgId, p_locations: chosen, p_name: name, p_email: email })
      if (!error) { onLink({ token: data as string, name: name.trim() }); close(); problem = '' }
      else if (error.code === 'P0001') problem = error.message
      else if (error.code) problem = 'No se pudo crear la invitación. Probá de nuevo.'
    } catch { /* queda el aviso */ }
    setError(problem)
    setSending(false)
    onChanged()
  }

  if (!open) return <button type="button" onClick={() => { onLink(null); setOpen(true) }} className="mt-3 min-h-11 text-sm text-gray-300 underline hover:text-white">Sumar otro dueño</button>
  return (
    <form onSubmit={submit} className="mt-3 max-w-md border-t border-white/10 pt-4 text-sm">
      <label htmlFor={`dueno-${orgId}`} className="mb-1.5 block text-gray-300">Nombre del dueño</label>
      <input id={`dueno-${orgId}`} required maxLength={100} value={name} onChange={e => setName(e.target.value)} className={`${inputClass} mb-3`} />
      <label htmlFor={`dueno-correo-${orgId}`} className="mb-1.5 block text-gray-300">Correo del dueño</label>
      <input id={`dueno-correo-${orgId}`} type="email" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputClass} mb-3`} />
      <fieldset className="mb-3">
        <legend className="text-gray-300">Locales</legend>
        {places.map(p => (
          <label key={p.id} className="flex min-h-11 items-center gap-3">
            <input type="checkbox" checked={chosen.includes(p.id)} onChange={e => setChosen(c => e.target.checked ? [...c, p.id] : c.filter(id => id !== p.id))} className="size-5" />
            <span className="wrap-anywhere">{p.name}</span>
          </label>
        ))}
      </fieldset>
      {error && <p role="alert" className="mb-3 text-red-400">{error}</p>}
      <div className="flex gap-3">
        <PrimaryButton type="submit" disabled={sending}>{sending ? 'Creando...' : 'Crear invitación'}</PrimaryButton>
        <button type="button" disabled={sending} onClick={close} className="min-h-11 px-3 text-gray-300 hover:text-white">Cancelar</button>
      </div>
    </form>
  )
}
