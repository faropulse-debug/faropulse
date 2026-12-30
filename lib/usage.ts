import type { UsageEvent } from '@/lib/usage-events'

/** Registra un evento de uso. No espera respuesta y nunca falla: la app sigue igual. */
export function trackUsage(event: UsageEvent, { locationId, detail }: { locationId?: string | null; detail?: string } = {}): void {
  try {
    // keepalive: el evento sale aunque la página cambie enseguida.
    fetch('/api/usage', {
      method:    'POST',
      headers:   { 'Content-Type': 'application/json' },
      body:      JSON.stringify({ event, location_id: locationId ?? undefined, detail }),
      keepalive: true,
    })?.catch(() => {})
  } catch {
    // Sin registro, pero sin molestar.
  }
}
