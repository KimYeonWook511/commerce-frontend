import { type HTMLAttributes } from 'react'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  className?: string
}

export default function Card({ className = '', children, ...props }: CardProps) {
  return (
    <div
      {...props}
      className={`bg-white rounded-(--radius-lg) shadow-(--shadow-card) ${className}`}
    >
      {children}
    </div>
  )
}
