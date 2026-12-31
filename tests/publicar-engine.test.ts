import { expect, it } from 'vitest'
import { planificar } from '@/scripts/lib/publicar-engine'
import type { MigrationFile } from '@/scripts/lib/migration-registry'

const archivo = (version: string, sha256 = `h${version}`): MigrationFile => ({ version, name: 'x', file: `${version}_x.sql`, sql: '', sha256 })
const fila = (version: string, sha256: string | null = `h${version}`) => ({ version, sha256, origin: 'aplicada' })
const A = archivo('1'), B = archivo('2'), C = archivo('3')

it('aplica lo que falta, en orden, o nada', () => {
  expect(planificar([A, B, C], [fila('1')])).toEqual([B, C])
  expect(planificar([A, B], [fila('2'), fila('1')])).toEqual([])
})

it.each([
  ['el registro vino vacío', [A], [], 'vacío'],
  ['un archivo cambió después de aplicarse', [A, B], [fila('1', 'otra')], 'cambió'],
  ['la base tiene una que el repo no', [A], [fila('1'), fila('9')], 'sin archivo: 9'],
  ['una aplicada no tiene huella', [A, B], [fila('1', null)], 'sin huella: 1'],
  ['una llegó tarde', [A, B, C], [fila('1'), fila('3')], 'salteada: 2_x.sql'],
])('frena si %s', (_, archivos, filas, motivo) => {
  expect(() => planificar(archivos, filas)).toThrow(motivo)
})
