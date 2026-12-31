'use client'

import { useState } from 'react'
import { PrimaryButton } from '@/components/plataforma/ui'
import { ROLE_LABELS } from '@/lib/role-labels'
import { getSupabase } from '@/lib/supabase'
import { TEAM_ROLES, teamError, type Access } from '@/lib/team'
import type { Role } from '@/types/auth'

/** El acceso de una persona a un local. Al dueño no se lo toca desde acá: lo maneja el administrador. */
export function PersonAccess({ userId, person, place, access, onChanged }: { userId: string; person: string; place: string; access: Access; onChanged: () => void }) {
  const [mode, setMode] = useState<'ver' | 'cambiar' | 'quitar'>('ver')
  const [role, setRole] = useState<Role>(access.rol)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function run(action: 'team_set_role' | 'team_remove', args: object) {
    setSending(true)
    setError('')
    let problem = 'No hubo respuesta. Actualizá la lista antes de repetir.'
    try {
      const { error } = await getSupabase().rpc(action, { p_location_id: access.local, p_user_id: userId, ...args })
      if (!error) { problem = ''; setMode('ver') }
      else if (error.code) problem = teamError(error)
    } catch { /* queda el aviso */ }
    setError(problem)
    setSending(false)
    onChanged()
  }
  const back = <button type="button" disabled={sending} onClick={() => { setMode('ver'); setRole(access.rol); setError('') }} className="min-h-11 px-2 text-gray-300 hover:text-white">Volver</button>

  return (
    <li className="mt-1">
      <div className="flex flex-wrap items-center gap-x-4 text-gray-300">
        <span className="wrap-anywhere">{place}: {ROLE_LABELS[access.rol]}</span>
        {access.rol !== 'owner' && mode === 'ver' && (
          <button type="button" onClick={() => { setRole(access.rol); setMode('cambiar') }} aria-label={`Cambiar el acceso de ${person} en ${place}`} className="min-h-11 underline hover:text-white">Cambiar</button>
        )}
      </div>
      {mode === 'cambiar' && (
        <div className="flex flex-wrap items-center gap-3 py-2">
          <select aria-label={`Rol de ${person} en ${place}`} value={role} onChange={e => setRole(e.target.value as Role)} className="min-h-11 rounded-lg border border-white/10 bg-gray-900 px-3">
            {TEAM_ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
          <PrimaryButton type="button" disabled={sending || role === access.rol} onClick={() => void run('team_set_role', { p_role: role })}>{sending ? 'Guardando...' : 'Guardar'}</PrimaryButton>
          <button type="button" disabled={sending} onClick={() => setMode('quitar')} className="min-h-11 px-2 text-red-400 underline hover:text-red-300">Quitar acceso</button>
          {back}
        </div>
      )}
      {mode === 'quitar' && (
        <div className="py-2">
          <p>¿Quitarle a {person} el acceso a {place}? Deja de entrar en el momento.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={sending} onClick={() => void run('team_remove', {})} className="min-h-11 px-2 text-red-400 underline hover:text-red-300">{sending ? 'Quitando...' : 'Sí, quitar'}</button>
            {back}
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-red-400">{error}</p>}
    </li>
  )
}
