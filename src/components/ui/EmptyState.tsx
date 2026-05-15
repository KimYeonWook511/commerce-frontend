import { Link } from 'react-router-dom'

interface EmptyStateProps {
  title: string
  description?: string
  action?: { label: string; href: string }
}

export default function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-20 text-center">
      <p className="text-4xl font-bold text-(--color-primary)">{title}</p>
      {description && <p className="text-(--color-muted)">{description}</p>}
      {action && (
        <Link
          to={action.href}
          className="mt-2 inline-flex items-center rounded-(--radius-md) bg-(--color-primary) px-4 py-2.5 text-sm font-medium text-white hover:bg-(--color-primary-hover) transition-colors"
        >
          {action.label}
        </Link>
      )}
    </div>
  )
}
