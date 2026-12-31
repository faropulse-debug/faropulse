import type { MigrationFile, RegistryRow } from './migration-registry'
import { revisarRegistro } from './control-engine'

/** Qué falta aplicar, en orden. Lanza si el registro de la base no permite saberlo con certeza. */
export function planificar(archivos: MigrationFile[], filas: RegistryRow[]): MigrationFile[] {
  if (filas.length === 0) throw new Error('El registro de la base vino vacío')
  const { pending, altered, unknown, sinHuella } = revisarRegistro(archivos, filas)
  const problemas = [
    ...altered.map(m => `el archivo cambió después de aplicarse: ${m.file}`),
    ...unknown.map(v => `aplicada y sin archivo: ${v}`),
    ...sinHuella.map(v => `sin huella: ${v}`),
  ]
  // Una anterior a la última aplicada llegó tarde: nadie probó ese orden.
  const ultima = filas.map(f => f.version).sort().at(-1)!
  problemas.push(...pending.filter(m => m.version < ultima).map(m => `quedó salteada: ${m.file}`))
  if (problemas.length > 0) throw new Error(`El registro no coincide con el repo:\n${problemas.map(p => `  ${p}`).join('\n')}`)
  return pending
}
