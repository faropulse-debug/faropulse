/**
 * Registro de migraciones (S2-5): qué tiene STG, qué le falta y qué archivo cambió
 * después de aplicarse. Solo se conecta a STG.
 *
 *   npx tsx scripts/migraciones.ts estado
 *   npx tsx scripts/migraciones.ts aplicar supabase/migrations/<archivo>.sql
 *   npx tsx scripts/migraciones.ts verificadas <hasta-version> [--menos v1,v2]
 *   npx tsx scripts/migraciones.ts bloque <version>...
 *
 * aplicar: una migración y su registro, en la misma transacción. Reemplaza a
 *   scripts/diag/apply-migration.ts. Frena si hay una anterior sin aplicar.
 * verificadas: registra las que ya estaban antes de que existiera el registro. Correlo
 *   solo después de comprobar el esquema con scripts/audit-schema.ts.
 * bloque: no se conecta a nada. Escribe en la salida el SQL de aplicar y registrar
 *   esas versiones, para PROD (AGENTS.md, regla 12: no se publica).
 *
 * Config: PROJECT_REF y SUPABASE_ACCESS_TOKEN del entorno o de .env.staging.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { executeSql } from './lib/supabase-api'
import { buildBackfill, buildTransaction, compareRegistry, readMigrations, type RegistryRow } from './lib/migration-registry'

const STG_REF = 'egjxyskqhnmuqwkrbshu'

function stagingConfig() {
  if (!process.env.SUPABASE_ACCESS_TOKEN && fs.existsSync('.env.staging')) process.loadEnvFile('.env.staging')
  const projectRef = process.env.PROJECT_REF
    ?? process.env.NEXT_PUBLIC_SUPABASE_URL?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/)?.[1]
  const token = process.env.SUPABASE_ACCESS_TOKEN
  if (projectRef !== STG_REF) throw new Error(`Este script solo se conecta a STG (detectado: ${projectRef ?? 'nada'})`)
  if (!token) throw new Error('Falta SUPABASE_ACCESS_TOKEN')
  return { projectRef, token }
}

async function readRegistry(config: ReturnType<typeof stagingConfig>): Promise<RegistryRow[] | null> {
  const [{ exists }] = await executeSql(
    `SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS exists`, config)
  if (!exists) return null
  return await executeSql('SELECT version, sha256, origin FROM supabase_migrations.schema_migrations', config) as unknown as RegistryRow[]
}

async function main() {
  const [command = 'estado', ...args] = process.argv.slice(2)
  const files = readMigrations()

  if (command === 'bloque') {
    const missing = args.filter(v => !files.some(f => f.version === v))
    if (args.length === 0 || missing.length > 0) throw new Error(`Versiones inexistentes o ausentes: ${missing.join(', ')}`)
    console.log(buildTransaction(files.filter(f => args.includes(f.version))))
    return
  }

  const config = stagingConfig()
  const rows = await readRegistry(config)
  const { pending, altered, unknown } = compareRegistry(files, rows ?? [])

  if (command === 'estado') {
    if (!rows) throw new Error('STG todavía no tiene el registro de migraciones')
    console.log(`STG: ${rows.length} registradas · ${files.length} en esta rama`)
    for (const m of pending) console.log(`🔵 pendiente  ${m.file}`)
    for (const v of unknown) console.log(`🟡 no está en esta rama  ${v}`)
    for (const m of altered) console.log(`🔴 el archivo cambió después de aplicarse  ${m.file}`)
    if (altered.length > 0) process.exit(1)
    console.log('✅ Ningún archivo cambió después de aplicarse')
    return
  }

  if (command === 'aplicar') {
    const migration = files.find(f => f.file === path.basename(args[0] ?? ''))
    if (!migration) throw new Error('Uso: migraciones.ts aplicar supabase/migrations/<archivo>.sql')
    if (rows) {
      if (!pending.includes(migration)) throw new Error(`${migration.file} ya está registrada en STG`)
      const earlier = pending.filter(m => m.version < migration.version)
      if (earlier.length > 0) throw new Error(`Antes faltan: ${earlier.map(m => m.file).join(', ')}`)
    }
    await executeSql(buildTransaction([migration]), config)
    console.log(`OK — ${migration.file} aplicada y registrada en STG`)
    return
  }

  if (command === 'verificadas') {
    const [until] = args
    if (!/^\d+$/.test(until ?? '')) throw new Error('Uso: migraciones.ts verificadas <hasta-version> [--menos v1,v2]')
    const except = args[1] === '--menos' ? (args[2] ?? '').split(',') : []
    const verified = files.filter(m => m.version <= until && !except.includes(m.version))
    await executeSql(buildBackfill(verified), config)
    console.log(`OK — ${verified.length} registradas como verificadas en STG`)
    return
  }

  throw new Error(`Comando desconocido: ${command}`)
}

main().catch(err => { console.error('❌ ', err instanceof Error ? err.message : err); process.exit(1) })
