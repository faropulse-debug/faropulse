import { useCallback, useEffect, useRef, useState } from 'react'

export const post = (url: string, body: object) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Lo que dice el servidor de un enlace personal. El código va después del # de la dirección. */
export function useLinkInfo<T>(url: string) {
  const [info, setInfo] = useState<T | 'cargando' | 'error' | 'listo'>('cargando')
  /** El código del enlace que se está viendo. Se usa ese, aunque cambie la dirección. */
  const [token, setToken] = useState('')

  const load = useCallback(() => {
    let cancelled = false
    const current = window.location.hash.slice(1)
    post(url, { token: current })
      .then(res => { if (!res.ok) throw new Error(); return res.json() })
      .then(data => { if (!cancelled) { setToken(current); setInfo(data) } }, () => { if (!cancelled) setInfo('error') })
    return () => { cancelled = true }
  }, [url])
  /** Descarta la consulta en curso: vale solo la última. */
  const cancel = useRef(() => {})
  const restart = useCallback(() => { cancel.current(); setInfo('cargando'); cancel.current = load() }, [load])
  useEffect(() => {
    cancel.current = load()
    // Otro enlace abierto en esta misma pestaña: se empieza de nuevo con ese.
    window.addEventListener('hashchange', restart)
    return () => { cancel.current(); window.removeEventListener('hashchange', restart) }
  }, [load, restart])

  /** El enlace que se ve ya cumplió. Si en el medio se abrió otro, no dice nada de ese. */
  const finish = () => { if (window.location.hash.slice(1) === token) setInfo('listo') }
  return { info, token, restart, finish }
}
