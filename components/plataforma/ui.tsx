import type { ButtonHTMLAttributes, ReactNode } from 'react'

export const inputClass = 'w-full rounded-lg border border-white/10 bg-black/30 px-4 py-3 outline-none focus:ring-2 focus:ring-amber-500'

export function PrimaryButton({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={`min-h-11 rounded-lg bg-amber-500 px-5 font-medium text-gray-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50 ${className}`} />
}

export const Loading = ({ children = 'Cargando...' }: { children?: ReactNode }) => <p role="status" className="text-center text-gray-400">{children}</p>

export function LoadError({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <div role="alert" className="text-center">
      <p className="mb-4 text-gray-200">{children}</p>
      <PrimaryButton type="button" onClick={onRetry}>Reintentar</PrimaryButton>
    </div>
  )
}
