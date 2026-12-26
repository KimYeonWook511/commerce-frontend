import { useIsCartChanging } from '../../hooks/useCart'
import Button from '../ui/Button'
import { firstClickOnly } from './firstClickOnly'

interface AddToCartButtonProps {
  isSoldOut: boolean
  /** 이 화면에서 보낸 담기의 답을 기다린다 */
  isSending: boolean
  onClick: () => void
}

export default function AddToCartButton({ isSoldOut, isSending, onClick }: AddToCartButtonProps) {
  const isChanging = useIsCartChanging()

  return (
    <Button
      variant="secondary"
      size="lg"
      className="flex-1 px-3!"
      loading={isSending}
      disabled={isSoldOut || isChanging}
      onClick={firstClickOnly(onClick)}
    >
      {isSoldOut ? '품절' : '장바구니 담기'}
    </Button>
  )
}
