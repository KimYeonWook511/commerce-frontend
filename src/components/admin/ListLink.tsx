import { Link } from 'react-router-dom'

export default function ListLink({ to }: { to: string }) {
  return (
    <Link to={to} className="text-sm text-(--color-muted) transition-colors hover:text-(--color-primary)">
      ← 목록으로
    </Link>
  )
}
