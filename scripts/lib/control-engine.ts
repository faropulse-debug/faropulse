import { createHash } from 'node:crypto'
import { compareRegistry, type MigrationFile, type RegistryRow } from './migration-registry'

/** Una pieza de la estructura, tal como la devuelve publicacion/control/estructura.sql. */
export interface Pieza { parte: string; objeto: string; definicion: string }
export interface Diferencia { clave: string; parte: string; tipo: 'falta' | 'de más' | 'distinto'; esperada?: string; real?: string }
/** clave → [huella en el repo, huella en la base]. "-" si de ese lado no existe. */
export type Conocidas = Record<string, [string, string]>

const huella = (definicion?: string) => definicion === undefined ? '-' : createHash('sha256').update(definicion).digest('hex').slice(0, 16)
export const anotar = (d: Diferencia): [string, string] => [huella(d.esperada), huella(d.real)]

function indexar(piezas: Pieza[]) {
  const mapa = new Map(piezas.map(p => [`${p.parte} ${p.objeto}`, p]))
  if (mapa.size === 0) throw new Error('No se pudo leer la estructura: vino vacía')
  // Una definición sin valor sería igual a cualquier otra sin valor.
  if (piezas.some(p => typeof p.definicion !== 'string')) throw new Error('Una pieza vino sin definición: no se puede comparar')
  if (mapa.size !== piezas.length) throw new Error('Hay dos piezas con el mismo nombre: no se pueden comparar')
  return mapa
}

/**
 * Compara, letra por letra, la base real con la que arman las migraciones. Una diferencia
 * conocida vale solo mientras los dos lados sigan como cuando se anotó.
 */
export function comparar(esperado: Pieza[], real: Pieza[], conocidas: Conocidas) {
  const e = indexar(esperado), r = indexar(real)
  const nuevas: Diferencia[] = []
  const usadas = new Set<string>()
  for (const clave of [...new Set([...e.keys(), ...r.keys()])].sort()) {
    const a = e.get(clave), b = r.get(clave)
    if (a && b && a.definicion === b.definicion) continue
    const d: Diferencia = { clave, parte: (a ?? b)!.parte, tipo: !b ? 'falta' : !a ? 'de más' : 'distinto', esperada: a?.definicion, real: b?.definicion }
    if (JSON.stringify(conocidas[clave]) === JSON.stringify(anotar(d))) usadas.add(clave)
    else nuevas.push(d)
  }
  return { nuevas, conocidas: usadas.size, resueltas: Object.keys(conocidas).filter(c => !usadas.has(c)) }
}

/** El registro tiene que estar completo y con todas las huellas: sin huella no se puede afirmar nada. */
export function revisarRegistro(archivos: MigrationFile[], filas: RegistryRow[]) {
  const { pending, altered, unknown } = compareRegistry(archivos, filas)
  return { pending, altered, unknown, sinHuella: filas.filter(f => !f.sha256).map(f => f.version) }
}
