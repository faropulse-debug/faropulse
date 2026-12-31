import type { FinancialResult } from '@/hooks/useDashboardData'

const PAGINA = 1000

interface Respuesta { data: FinancialResult[] | null; error: unknown; status?: number }

/**
 * Lee el P&L entero. La API devuelve hasta 1000 filas por pedido, y lo que cortaría es lo más
 * nuevo: se vería el resultado de un mes viejo como si fuera el último. Si una página falla,
 * falla todo: un P&L a medias daría meses faltantes que no faltan.
 */
export async function readAllPnl(page: (from: number, to: number) => PromiseLike<Respuesta>): Promise<Respuesta> {
  const rows: FinancialResult[] = []
  for (;;) {
    const res = await page(rows.length, rows.length + PAGINA - 1)
    if (res.error) return res
    rows.push(...(res.data ?? []))
    if ((res.data?.length ?? 0) < PAGINA) return { ...res, data: rows }
  }
}
