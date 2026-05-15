interface BadgeProps {
  variant?: 'default' | 'success' | 'danger'
  className?: string
  children: React.ReactNode
}

const variantClasses = {
  default: 'bg-(--color-surface) text-(--color-muted)',
  success: 'bg-green-50 text-green-700',
  danger: 'bg-red-50 text-red-600',
}

export default function Badge({ variant = 'default', className = '', children }: BadgeProps) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${variantClasses[variant]} ${className}`}>
      {children}
    </span>
  )
}
