import { ROLE_LABELS } from '@/lib/role-labels'
import type { TeamChange } from '@/lib/team'

const when = (value: string) => new Date(value).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })
const what = ({ antes, ahora }: TeamChange) => !antes ? `Entró como ${ahora && ROLE_LABELS[ahora]}`
  : !ahora ? `Se le quitó el acceso (era ${ROLE_LABELS[antes]})`
  : `Pasó de ${ROLE_LABELS[antes]} a ${ROLE_LABELS[ahora]}`

/** Los últimos cambios de acceso y quién hizo cada uno. */
export function ChangeLog({ changes }: { changes: TeamChange[] | null }) {
  return (
    <section aria-labelledby="cambios" className="mt-8">
      <h2 id="cambios" className="mb-3 text-lg font-medium">Últimos cambios</h2>
      {changes === null ? <p role="alert" className="text-sm text-gray-300">No se pudieron cargar los cambios.</p>
        : changes.length === 0 ? <p className="text-sm text-gray-400">Todavía no hay cambios anotados.</p> : (
          <ul className="space-y-3 text-sm">
            {changes.map(c => (
              <li key={c.id} className="border-t border-white/10 pt-3">
                <p><span className="font-medium">{c.persona}</span> · {c.local}</p>
                <p className="text-gray-300">{what(c)}</p>
                <p className="text-gray-400">{when(c.fecha)} · Lo hizo {c.quien}</p>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
