/**
 * RB-6 · Control diario, solo lectura: el registro de migraciones y la estructura de la base
 * real tienen que ser los del repo. No lee datos de clientes.
 *
 * El repo es público y sus logs también: acá solo se imprimen cantidades por tipo. El detalle
 * va al archivo de CONTROL_INFORME, que el workflow guarda en el repo privado.
 *
 * Entorno: SHADOW_DB_URL, CONTROL_DB_HOST, CONTROL_DB_USUARIO, CONTROL_DB_CLAVE, CONTROL_INFORME
 * CONTROL_PROYECTO, el proyecto que se espera, y CONTROL_CONOCIDAS, el archivo de diferencias conocidas.
 */
import * as fs from 'node:fs'
import postgres from 'postgres'
import { anotar, comparar, revisarRegistro, type Conocidas, type Pieza } from './lib/control-engine'
import { INHERITED, readMigrations, type RegistryRow } from './lib/migration-registry'

function env(nombre: string): string {
  const valor = process.env[nombre]
  if (!valor) { console.log(`::error::Falta ${nombre}`); process.exit(2) }
  return valor
}

async function main() {
  const consulta = fs.readFileSync('publicacion/control/estructura.sql', 'utf8')
  const conocidas = JSON.parse(fs.readFileSync(env('CONTROL_CONOCIDAS'), 'utf8')) as Conocidas
  const host = env('CONTROL_DB_HOST')
  if (!env('CONTROL_DB_USUARIO').endsWith(`.${env('CONTROL_PROYECTO')}`)) { console.log('::error::Las claves no son del proyecto esperado'); process.exit(2) }
  const repo = postgres(env('SHADOW_DB_URL'), { max: 1, onnotice: () => {} })
  const real = postgres({
    host, port: 5432, database: 'postgres', username: env('CONTROL_DB_USUARIO'), password: env('CONTROL_DB_CLAVE'),
    // Con ssl: 'require' esta librería cifra pero no comprueba quién está del otro lado.
    ssl: { ca: fs.readFileSync('publicacion/supabase-ca-2021.crt', 'utf8'), servername: host, rejectUnauthorized: true },
    max: 1, fetch_types: false, connect_timeout: 20, onnotice: () => {},
  })
  try {
    // El mismo search_path en las dos: de él depende cómo Postgres escribe los nombres.
    for (const db of [repo, real]) await db.unsafe('SET search_path = public')
    const [esperado, actual, registro] = await Promise.all([
      repo.unsafe(consulta), real.unsafe(consulta),
      real`SELECT version, sha256, origin FROM supabase_migrations.schema_migrations`,
    ])
    const { pending, altered, unknown, sinHuella } = revisarRegistro(readMigrations(), registro as unknown as RegistryRow[])
    const r = comparar(esperado as unknown as Pieza[], actual as unknown as Pieza[], conocidas)

    const informe = [
      ...pending.map(m => `REGISTRO falta aplicar: ${m.file}`),
      ...altered.map(m => `REGISTRO el archivo cambió después de aplicarse: ${m.file}`),
      ...unknown.map(v => `REGISTRO aplicada y sin archivo: ${v}`),
      ...sinHuella.map(v => `REGISTRO sin huella: ${v}`),
      ...r.nuevas.map(d => `${d.tipo.toUpperCase()} ${d.clave}\n  repo: ${d.esperada ?? '-'}\n  base: ${d.real ?? '-'}`),
    ]
    console.log(`Migraciones: ${registro.length} registradas · ${pending.length} sin aplicar · ${altered.length} cambiadas · ${unknown.length} sin archivo · ${sinHuella.length} sin huella`)
    // De las heredadas consta el archivo, no cuándo se aplicaron: por eso además se compara la estructura.
    console.log(`  de ellas, anteriores al registro: ${registro.filter(f => f.origin === INHERITED).length}`)
    console.log(`Estructura: ${actual.length} piezas · ${r.nuevas.length} diferencias nuevas · ${r.conocidas} conocidas`)
    if (r.resueltas.length > 0) console.log(`Conocidas que ya no están o cambiaron: ${r.resueltas.length}`)
    if (informe.length === 0) {
      console.log(r.conocidas === 0 ? '✅ La base es la del repo' : `✅ Sin diferencias nuevas. Siguen las ${r.conocidas} conocidas.`)
      return
    }

    const porParte = new Map<string, number>()
    for (const d of r.nuevas) porParte.set(d.parte, (porParte.get(d.parte) ?? 0) + 1)
    for (const [parte, n] of porParte) console.log(`  ${parte}: ${n}`)
    if (r.nuevas.length > 0) informe.push('', 'Para anotarlas como conocidas:', JSON.stringify(Object.fromEntries(r.nuevas.map(d => [d.clave, anotar(d)])), null, 2))
    fs.writeFileSync(env('CONTROL_INFORME'), informe.join('\n') + '\n', { mode: 0o600 })
    fs.appendFileSync(process.env.GITHUB_OUTPUT ?? '/dev/null', 'informe=si\n')
    console.log('::error::La base no coincide con el repo. El detalle queda en el repo privado.')
    process.exitCode = 1
  } finally { await Promise.all([repo.end(), real.end()]) }
}

// El texto de un error puede traer el servidor, el usuario o datos: solo se muestra su código.
main().catch(err => {
  const codigo = String((err as { code?: unknown } | null)?.code ?? '')
  console.log(`::error::El control no terminó. Código: ${/^[A-Z0-9_]{3,40}$/.test(codigo) ? codigo : 'sin código'}`)
  process.exit(2)
})
