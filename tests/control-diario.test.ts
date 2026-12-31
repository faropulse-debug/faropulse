import { describe, expect, it } from 'vitest'
import { anotar, comparar, revisarRegistro, type Conocidas, type Pieza } from '../scripts/lib/control-engine'

const p = (parte: string, objeto: string, definicion: string): Pieza => ({ parte, objeto, definicion })
const base = [p('tabla', 'ventas', 'r'), p('función', 'f()', "SELECT 'A  B'"), p('permiso', 'ventas anon', 'SELECT')]
const con = (i: number, definicion: string) => base.map((x, n) => n === i ? { ...x, definicion } : x)
const anotadas = (e: Pieza[], r: Pieza[]): Conocidas => Object.fromEntries(comparar(e, r, {}).nuevas.map(d => [d.clave, anotar(d)]))

describe('Control diario: la base contra el repo', () => {
  it('dos bases iguales no tienen diferencias', () => {
    expect(comparar(base, base, {})).toEqual({ nuevas: [], conocidas: 0, resueltas: [] })
  })

  it('compara letra por letra: también lo que está adentro de un texto', () => {
    expect(comparar(base, con(1, "SELECT 'A B'"), {}).nuevas).toHaveLength(1)
    expect(comparar(con(1, "SELECT '--uno'"), con(1, "SELECT '--dos'"), {}).nuevas).toHaveLength(1)
  })

  it('avisa si algo falta, sobra o cambia de permiso', () => {
    const real = [base[1], p('permiso', 'ventas anon', 'INSERT,SELECT'), p('índice', 'ventas.i', 'x')]
    expect(comparar(base, real, {}).nuevas.map(d => [d.clave, d.tipo])).toEqual([
      ['permiso ventas anon', 'distinto'], ['tabla ventas', 'falta'], ['índice ventas.i', 'de más'],
    ])
  })

  it('una diferencia conocida deja de valer si cambia cualquiera de los dos lados', () => {
    const real = con(2, 'INSERT')
    const conocidas = anotadas(base, real)
    expect(comparar(base, real, conocidas)).toEqual({ nuevas: [], conocidas: 1, resueltas: [] })
    expect(comparar(base, con(2, 'DELETE'), conocidas).nuevas).toHaveLength(1)
    expect(comparar(con(2, 'UPDATE'), real, conocidas).nuevas).toHaveLength(1)
    // El repo la saca y la base la conserva.
    expect(comparar(base.slice(0, 2), real, conocidas).nuevas.map(d => d.tipo)).toEqual(['de más'])
  })

  it('una que falta en la base también se puede anotar, y avisa si aparece distinta', () => {
    const conocidas = anotadas(base, base.slice(0, 2))
    expect(comparar(base, base.slice(0, 2), conocidas).nuevas).toEqual([])
    expect(comparar(base, con(2, 'ALL'), conocidas).nuevas).toHaveLength(1)
    expect(comparar(base, base, conocidas).resueltas).toEqual(['permiso ventas anon'])
  })

  it('una lectura vacía o repetida es una falla, no una base igual', () => {
    expect(() => comparar(base, [], {})).toThrow('vacía')
    expect(() => comparar(base, [...base, base[0]], {})).toThrow('mismo nombre')
  })

  it('una pieza sin definición es una falla', () => {
    const nula = [{ parte: 'tipo', objeto: 't', definicion: null as unknown as string }]
    expect(() => comparar(nula, nula, {})).toThrow('sin definición')
  })

  it('una migración registrada sin huella no se da por buena', () => {
    const archivo = { version: '1', name: 'a', file: '1_a.sql', sql: '', sha256: 'x' }
    expect(revisarRegistro([archivo], [{ version: '1', sha256: null, origin: null }]).sinHuella).toEqual(['1'])
    expect(revisarRegistro([archivo], [{ version: '1', sha256: 'x', origin: null }]).sinHuella).toEqual([])
  })
})
