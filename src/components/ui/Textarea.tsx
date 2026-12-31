import { forwardRef, useId, type TextareaHTMLAttributes } from 'react'

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  error?: string
}

const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, className = '', id, ...props }, ref) => {
    const generatedId = useId()
    const textareaId = id ?? generatedId
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={textareaId} className="text-sm font-medium text-(--color-primary)">
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          {...props}
          className={`w-full rounded-(--radius-md) border px-3 py-2.5 text-sm outline-none transition-colors placeholder:text-(--color-muted) focus:border-(--color-primary) ${error ? 'border-red-500' : 'border-(--color-border)'} ${className}`}
        />
        {error && <p className="text-xs text-red-500">{error}</p>}
      </div>
    )
  },
)
Textarea.displayName = 'Textarea'

export default Textarea
