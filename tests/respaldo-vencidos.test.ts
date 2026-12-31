// @vitest-environment node
// RB-4 · Qué respaldos se pueden borrar.
import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'

const expired = (branches: string[], today = '2026-12-30') => execFileSync('bash', ['publicacion/respaldo/vencidos.sh'], {
  input: branches.map(b => `${b}\n`).join(''), env: { ...process.env, HOY: today }, encoding: 'utf8',
}).split('\n').filter(Boolean)
const daily = (from: string, days: number) => Array.from({ length: days }, (_, i) => {
  const day = new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10)
  return `prod/${day}T073000Z`
})

it('guarda 14 días y el primero de cada mes durante un año', () => {
  const all = daily('2025-11-15', 411) // hasta el 30/12/2026
  const gone = expired(all)
  const kept = all.filter(b => !gone.includes(b)).map(b => b.slice(5, 15))
  expect(kept.filter(d => d >= '2026-12-16')).toHaveLength(15)
  expect(kept.filter(d => d < '2026-12-16')).toEqual(
    ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'])
})

it('si el respaldo dejó de correr, nunca borra los últimos 14', () => {
  expect(expired(daily('2024-01-01', 14))).toEqual([])
  expect(expired(daily('2024-01-02', 15))).toEqual(['prod/2024-01-02T073000Z'])
})

it('no toca nombres que no son de un respaldo', () => {
  expect(expired(['main', 'prod/otra-cosa', 'prod/2020-01-01'])).toEqual([])
  expect(expired([])).toEqual([])
})
