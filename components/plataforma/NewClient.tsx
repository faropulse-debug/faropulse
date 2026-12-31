'use client'

import { useState, type FormEvent } from 'react'
import { InvitationLink } from '@/components/plataforma/InvitationLink'
import { inputClass, PrimaryButton } from '@/components/plataforma/ui'
import type { PlatformClient } from '@/lib/platform-client'

/** SF-1 · Alta de un cliente, sus locales y su dueño. La base crea todo o nada. */
export function NewClient({ db, onCreated }: { db: PlatformClient; onCreated: () => void }) {
  const [open, setOpen] = useState(false)
  const [client, setClient] = useState('')
  const [locations, setLocations] = useState([''])
  const [owner, setOwner] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [created, setCreated] = useState<{ token: string; name: string } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    // Sin respuesta no se sabe si llegó a crearse: se mira la lista antes de repetir.
    let problem = 'No hubo respuesta. Fijate en la lista si el cliente se creó antes de repetir.'
    try {
      const { data, error } = await db.rpc('platform_create_client', { p_client: client, p_locations: locations, p_owner_name: owner, p_owner_email: email })
      if (!error) {
        setCreated({ token: data as string, name: owner.trim() })
        setOpen(false); setClient(''); setLocations(['']); setOwner(''); setEmail('')
        setSending(false)
        onCreated()
        return
      }
      if (error.code === 'P0001') problem = error.message
      else if (error.code) problem = 'No se pudo crear el cliente. Probá de nuevo.'
    } catch { /* queda el aviso de que no hubo respuesta */ }
    setError(problem)
    setSending(false)
    onCreated()
  }

  return (
    <div className="mb-6 space-y-4">
      {created && <InvitationLink key={created.token} {...created} />}
      {!open ? <PrimaryButton type="button" onClick={() => { setCreated(null); setOpen(true) }}>Nuevo cliente</PrimaryButton> : (
        <form onSubmit={submit} className="max-w-lg rounded-2xl border border-white/10 bg-white/[0.04] p-5">
          <label htmlFor="cliente" className="mb-1.5 block text-sm text-gray-300">Nombre del cliente</label>
          <input id="cliente" required maxLength={100} value={client} onChange={e => setClient(e.target.value)} className={`${inputClass} mb-4`} />
          <fieldset className="mb-4">
            <legend className="mb-1.5 text-sm text-gray-300">Locales</legend>
            {locations.map((name, i) => (
              <div key={i} className="mb-2 flex gap-2">
                <input aria-label={`Local ${i + 1}`} required maxLength={100} value={name} onChange={e => setLocations(ls => ls.map((l, j) => j === i ? e.target.value : l))} className={inputClass} />
                {locations.length > 1 && <button type="button" aria-label={`Quitar local ${i + 1}`} onClick={() => setLocations(ls => ls.filter((_, j) => j !== i))} className="min-h-11 min-w-11 rounded-lg text-gray-400 hover:text-white">✕</button>}
              </div>
            ))}
            {locations.length < 50 && <button type="button" onClick={() => setLocations(ls => [...ls, ''])} className="min-h-11 text-sm text-amber-400 hover:text-amber-300">+ Agregar local</button>}
          </fieldset>
          <label htmlFor="duenio" className="mb-1.5 block text-sm text-gray-300">Nombre del dueño</label>
          <input id="duenio" required maxLength={100} value={owner} onChange={e => setOwner(e.target.value)} className={`${inputClass} mb-4`} />
          <label htmlFor="correo-duenio" className="mb-1.5 block text-sm text-gray-300">Correo del dueño</label>
          <input id="correo-duenio" type="email" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputClass} mb-4`} />
          {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
          <div className="flex gap-3">
            <PrimaryButton type="submit" disabled={sending}>{sending ? 'Creando...' : 'Crear cliente'}</PrimaryButton>
            <button type="button" disabled={sending} onClick={() => setOpen(false)} className="min-h-11 px-3 text-sm text-gray-300 hover:text-white">Cancelar</button>
          </div>
        </form>
      )}
    </div>
  )
}
