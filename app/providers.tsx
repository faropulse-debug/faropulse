'use client'

import { usePathname } from 'next/navigation'
import { AuthProvider } from '@/providers/AuthProvider'

export function Providers({ children }: { children: React.ReactNode }) {
  // La administración tiene su propia sesión, y quien abre una invitación o no recuerda su clave
  // todavía no tiene: la del navegador ahí no cuenta.
  if (['/plataforma', '/invitacion', '/clave', '/forgot-password'].includes(usePathname())) return <>{children}</>
  return <AuthProvider>{children}</AuthProvider>
}
