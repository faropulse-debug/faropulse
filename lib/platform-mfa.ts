import type { PlatformClient } from '@/lib/platform-client'

/** Dos alcanzan: el de todos los días y el de respaldo, por si se pierde. */
export const DEVICE_NAMES = ['Dispositivo principal', 'Dispositivo de respaldo'] as const

export interface Device { id: string; name: string; addedAt: string }
export interface Enrollment { factorId: string; qr: string; secret: string }

export async function listDevices(db: PlatformClient): Promise<Device[]> {
  const { data, error } = await db.auth.mfa.listFactors()
  if (error) throw error
  return data.totp.map(f => ({ id: f.id, name: f.friendly_name ?? 'Dispositivo', addedAt: f.created_at }))
}

/** Prepara un dispositivo nuevo. Recién vale cuando se confirma con un código. */
export async function enrollDevice(db: PlatformClient): Promise<Enrollment> {
  const { mfa } = db.auth
  const { data: factors, error: listError } = await mfa.listFactors()
  if (listError) throw listError
  // Un intento anterior sin terminar no muestra otra vez su clave: se empieza de nuevo.
  for (const factor of factors.all.filter(f => f.status === 'unverified')) {
    const { error } = await mfa.unenroll({ factorId: factor.id })
    if (error) throw error
  }
  const name = DEVICE_NAMES.find(n => !factors.totp.some(f => f.friendly_name === n))
  if (!name) throw new Error('Ya hay dos dispositivos')
  const { data, error } = await mfa.enroll({ factorType: 'totp', issuer: 'FaroPulse', friendlyName: name })
  if (error) throw error
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret }
}

export type CodeResult = 'ok' | 'incorrecto' | 'vencido' | 'error'

/** Vale el código de cualquiera de los dispositivos. */
export async function checkCode(db: PlatformClient, factorIds: string[], code: string): Promise<CodeResult> {
  for (const factorId of factorIds) {
    const { error } = await db.auth.mfa.challengeAndVerify({ factorId, code })
    if (!error) return 'ok'
    if (error.code === 'mfa_factor_not_found') return 'vencido'
    if (error.code !== 'mfa_verification_failed') return 'error'
  }
  return 'incorrecto'
}
