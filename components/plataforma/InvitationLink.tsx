'use client'

import { useState } from 'react'
import { inputClass } from '@/components/plataforma/ui'
import { invitationUrl } from '@/lib/invitations'

export interface Link { token: string; name: string }

/** El enlace recién creado. Se ve una sola vez: después solo se puede generar otro. */
export function InvitationLink({ token, name }: Link) {
  const [copied, setCopied] = useState(false)
  const url = invitationUrl(token)
  const message = `Hola ${name}, este es tu acceso a FaroPulse. Es personal, sirve una sola vez y vence en 7 días: ${url}`
  return (
    <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/[0.06] p-4">
      <p className="mb-3 text-sm">Mandale este enlace a {name}. Sirve una sola vez, vence en 7 días y no se vuelve a mostrar.</p>
      <input readOnly aria-label="Enlace de invitación" value={url} onFocus={e => e.target.select()} className={`${inputClass} mb-3 text-sm`} />
      <div className="flex flex-wrap gap-3">
        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-amber-500 px-5 font-medium text-gray-950 hover:bg-amber-400">Enviar por WhatsApp</a>
        <button type="button" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => {})} className="min-h-11 rounded-lg border border-white/20 px-4 text-sm hover:bg-white/5">{copied ? 'Copiado' : 'Copiar enlace'}</button>
      </div>
    </div>
  )
}
