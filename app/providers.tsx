'use client'

import { usePathname } from 'next/navigation'
import { AuthProvider } from '@/providers/AuthProvider'

export function Providers({ children }: { children: React.ReactNode }) {
  // La administración tiene su propia sesión: la del navegador ahí no cuenta.
  if (usePathname() === '/plataforma') return <>{children}</>
  return <AuthProvider>{children}</AuthProvider>
}
