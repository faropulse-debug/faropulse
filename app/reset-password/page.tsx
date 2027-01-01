import { redirect } from 'next/navigation'

/** La dirección de los enlaces por correo, que ya no se usan. */
export default function ResetPasswordPage() {
  redirect('/forgot-password')
}
