import type { FinancialResult } from '@/hooks/useDashboardData'

const PAGINA = 1000

interface Respuesta { data: FinancialResult[] | null; error: unknown; status?: number }
type Page = (from: number, to: number) => PromiseLike<Respuesta>

/**
 * Lee el P&L entero. La API devuelve hasta 1000 filas por pedido, y lo que cortaría es lo más
 * nuevo: se vería el resultado de un mes viejo como si fuera el último.
 *
 * Con más de una página, alguien puede guardar un mes entre una y otra. Por eso se lee hasta que
 * dos vueltas seguidas dan lo mismo: así todas las filas son del mismo momento.
 */
export async function readAllPnl(page: Page): Promise<Respuesta> {
  let previous = await readOnce(page)
  if (previous.error || previous.data!.length < PAGINA) return previous
  for (let i = 0; i < 4; i++) {
    const current = await readOnce(page)
    if (current.error || JSON.stringify(current.data) === JSON.stringify(previous.data)) return current
    previous = current
  }
  return { data: null, error: { message: 'El P&L cambió mientras se leía' } }
}

/** Si una página falla, falla todo: un P&L a medias daría meses faltantes que no faltan. */
async function readOnce(page: Page): Promise<Respuesta> {
  const rows: FinancialResult[] = []
  for (;;) {
    const res = await page(rows.length, rows.length + PAGINA - 1)
    if (res.error) return res
    rows.push(...(res.data ?? []))
    if ((res.data?.length ?? 0) < PAGINA) return { ...res, data: rows }
  }
}
