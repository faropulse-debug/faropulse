'use client'

const AMBER = '#f5820a'

interface PulsoCardProps {
  label:           string
  value:           string
  /** null: no hay con qué comparar, no se muestra. */
  vsAnterior:      number | null
  subtitle?:       string
  tbd?:            boolean
  /** La consulta falló: se dice, en vez de mostrar un número que no es. */
  failed?:         boolean
  accentOverride?: string
}

export function PulsoCard({ label, value, vsAnterior, subtitle, tbd, failed, accentOverride }: PulsoCardProps) {
  const isUp        = (vsAnterior ?? 0) >= 0
  const accentColor = failed ? 'rgba(255,255,255,0.4)' : accentOverride ?? (isUp ? '#22c55e' : '#ef4444')
  return (
    <div style={{
      position: 'relative',
      background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)',
      borderRadius: '16px', backdropFilter: 'blur(20px)',
      padding: '22px 20px 18px', overflow: 'hidden',
    }}>
      <div style={{
        position: 'absolute', top: 0, left: '15%', right: '15%', height: '1px',
        background: `linear-gradient(90deg, transparent, ${accentColor}55, transparent)`,
      }} />
      <div style={{
        fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '0.6rem',
        letterSpacing: '0.18em', textTransform: 'uppercase',
        color: 'rgba(255,255,255,0.38)', marginBottom: '14px',
      }}>{label}</div>

      {tbd ? (
        <div style={{ marginBottom: '12px' }}>
          <span style={{
            display: 'inline-block',
            fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '0.72rem',
            letterSpacing: '0.18em', textTransform: 'uppercase',
            color: AMBER, background: 'rgba(245,130,10,0.12)',
            border: '1px solid rgba(245,130,10,0.3)',
            borderRadius: '6px', padding: '4px 10px',
          }}>TBD</span>
        </div>
      ) : failed ? (
        <div style={{
          fontFamily: 'var(--font-body)', fontWeight: 600, fontSize: '0.95rem',
          color: 'rgba(255,255,255,0.7)', marginBottom: '12px',
        }}>No se pudo cargar</div>
      ) : (
        <div style={{
          fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: '1.65rem',
          lineHeight: 1, color: 'rgba(255,255,255,0.92)', letterSpacing: '-0.02em', marginBottom: '12px',
        }}>{value}</div>
      )}

      {!tbd && !failed && vsAnterior !== null && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: '5px',
          fontFamily: 'var(--font-body)', fontSize: '0.72rem', color: accentColor,
          marginBottom: subtitle ? '6px' : 0,
        }}>
          <span>{isUp ? '▲' : '▼'}</span>
          <span style={{ fontWeight: 600 }}>{Math.abs(vsAnterior).toFixed(1)}%</span>
          <span style={{ color: 'rgba(255,255,255,0.28)', fontSize: '0.65rem' }}>vs período ant.</span>
        </div>
      )}

      {subtitle && (
        <div style={{
          fontFamily: 'var(--font-body)', fontSize: '0.63rem',
          color: 'rgba(255,255,255,0.25)', letterSpacing: '0.04em',
          marginTop: tbd ? '6px' : 0,
        }}>{subtitle}</div>
      )}
    </div>
  )
}
