import { useEffect, useId, useRef, type ReactNode } from 'react'
import Button from './Button'

interface ConfirmDialogProps {
  title: string
  children: ReactNode
  confirmLabel: string
  /** 창을 닫고 부른다 */
  onConfirm: () => void
  /** 확인, 취소, Esc 가운데 무엇으로 닫혀도 부른다. 부르는 쪽이 이 component를 치운다 */
  onClose: () => void
}

/** 화면에 놓이면 열리는 확인 창이다. 여는 동안 창 밖은 누를 수 없다. */
export default function ConfirmDialog({ title, children, confirmLabel, onConfirm, onClose }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    // StrictMode는 effect를 두 번 부르고, 열린 창을 다시 열면 오류를 내는 브라우저가 있다.
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const close = () => dialogRef.current?.close()

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-(--radius-lg) bg-white p-6 shadow-(--shadow-elevated) backdrop:bg-black/40"
    >
      <h2 id={titleId} className="text-lg font-bold">
        {title}
      </h2>
      <div className="mt-3 text-sm">{children}</div>
      <div className="mt-6 flex justify-end gap-2">
        {/* 브라우저는 창을 열 때 첫 버튼에 초점을 둔다. 실수로 확인하지 않도록 취소를 앞에 둔다. */}
        <Button variant="secondary" onClick={close}>
          취소
        </Button>
        <Button
          onClick={() => {
            close()
            onConfirm()
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  )
}
