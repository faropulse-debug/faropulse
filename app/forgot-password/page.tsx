import { LinkPage } from '@/components/LinkPage'

/** SF-17 · La clave se recupera con un enlace que genera el administrador, no por correo. */
export default function ForgotPasswordPage() {
  return (
    <LinkPage>
      <section className="mx-auto max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 sm:p-8">
        <h2 className="mb-3 text-lg font-medium">¿Olvidaste tu clave?</h2>
        <p className="mb-3 text-gray-200">Escribile a FaroPulse y pedí un enlace para elegir otra. Te llega por WhatsApp y vence en 24 horas.</p>
        <p className="mb-6 text-sm text-gray-400">Decinos el correo con el que ingresás.</p>
        <a href="/login" className="inline-flex min-h-11 items-center text-sm text-amber-400 hover:text-amber-300">← Volver al ingreso</a>
      </section>
    </LinkPage>
  )
}
