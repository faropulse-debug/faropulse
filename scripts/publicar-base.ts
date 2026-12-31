/**
 * RB-7 · Aplica en la base las migraciones que faltan, todas en una transacción, y las registra.
 * Solo lo corre .github/workflows/publicar.yml: es el único lugar con la clave de escritura.
 *
 * No reintenta nunca. Si se corta la conexión al confirmar no se sabe si quedó aplicado: la
 * corrida siguiente lee el registro y sigue desde lo que haya.
 */
import * as fs from 'node:fs'
import postgres from 'postgres'
import { buildTransaction, readMigrations, type RegistryRow } from './lib/migration-registry'
import { planificar } from './lib/publicar-engine'

function env(nombre: string) {
  const valor = process.env[nombre]
  if (!valor) { console.log(`::error::Falta ${nombre}`); process.exit(2) }
  return valor
}

async function main() {
  const host = env('ESCRITURA_DB_HOST'), username = env('ESCRITURA_DB_USUARIO')
  if (username !== `postgres.${env('PUBLICAR_PROYECTO')}`) { console.log('::error::La clave no es del proyecto esperado'); process.exit(2) }
  const db = postgres({
    host, port: 5432, database: 'postgres', username, password: env('ESCRITURA_DB_CLAVE'),
    ssl: { ca: fs.readFileSync('publicacion/supabase-ca-2021.crt', 'utf8'), servername: host, rejectUnauthorized: true },
    max: 1, fetch_types: false, connect_timeout: 20, onnotice: () => {},
  })
  const leer = async () => await db`SELECT version, sha256, origin FROM supabase_migrations.schema_migrations` as unknown as RegistryRow[]
  try {
    const archivos = readMigrations()
    const faltan = planificar(archivos, await leer())
    // Siempre, aunque no falte nada: la corrida anterior pudo cortarse justo antes de avisar.
    const recargarApi = () => db`NOTIFY pgrst, 'reload schema'`
    if (faltan.length === 0) { await recargarApi(); console.log('✅ La base ya tiene todas las migraciones'); return }
    for (const m of faltan) console.log(`Se aplica: ${m.file}`)
    // Si alguien está cargando datos se espera un momento; si no se libera, se cancela entero.
    await db`SET lock_timeout = '15s'`
    await db.unsafe(buildTransaction(faltan))
    const quedan = planificar(archivos, await leer())
    if (quedan.length > 0) throw new Error('Después de aplicar siguen faltando migraciones')
    await recargarApi()
    console.log(`✅ Aplicadas y registradas: ${faltan.length}`)
  } finally { await db.end({ timeout: 5 }) }
}

// Un error de la base puede traer datos en el texto: se muestra solo su código.
main().catch(err => {
  const codigo = (err as { code?: unknown } | null)?.code
  console.log(`::error::No se publicó. ${codigo ? `Código ${String(codigo).replace(/[^A-Z0-9_]/gi, '').slice(0, 40)}` : (err as Error).message.replaceAll('\n', '%0A')}`)
  process.exit(1)
})
