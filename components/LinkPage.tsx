import type { ReactNode } from 'react'

/** El marco de las páginas que se abren con un enlace personal. */
export function LinkPage({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-[100dvh] px-4 py-10" style={{ background: 'var(--color-bg-primary)' }}>
      <h1 className="mb-8 text-center text-xl font-semibold tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>
        FARO<span style={{ color: 'var(--color-accent-primary)' }}>PULSE</span>
      </h1>
      {children}
    </main>
  )
}

export function LinkDone({ children }: { children: string }) {
  return (
    <div className="text-center">
      <p role="status" className="mb-6 text-gray-200">{children}</p>
      {/* Recarga entera: el ingreso empieza sin nada de esta página. */}
      <a href="/login" className="inline-flex min-h-11 items-center rounded-lg bg-amber-500 px-5 font-medium text-gray-950 hover:bg-amber-400">Ingresar</a>
    </div>
  )
}
