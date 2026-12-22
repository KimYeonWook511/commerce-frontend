import { Link } from 'react-router-dom'
import { MAX_CART_QUANTITY, MIN_CART_QUANTITY, type CartItem } from '../../api/cart'
import { formatWon } from '../order/orderHistoryFormat'
import Button from '../ui/Button'
import { firstClickOnly } from './firstClickOnly'

/** 고를 수 없는 이유다. 살 수 있는 상품이면 `null`이다. */
const reasonOf = (item: CartItem): string | null => {
  switch (item.availability) {
    case 'DISCONTINUED':
      return '판매 종료'
    case 'SOLD_OUT':
      return '품절'
    case 'INSUFFICIENT_STOCK':
      return `재고 부족 · 남은 수량 ${item.stockQuantity}개`
    case 'AVAILABLE':
      return null
  }
}

const STEP_BUTTON_CLASS =
  'w-9 h-9 border border-(--color-border) rounded-(--radius-md) flex items-center justify-center hover:bg-(--color-surface) transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'

interface CartItemRowProps {
  item: CartItem
  selected: boolean
  /** 앞서 보낸 요청이 남아 있어 아무것도 바꿀 수 없다 */
  disabled: boolean
  onToggle: () => void
  onChangeQuantity: (quantity: number) => void
  onRemove: () => void
}

export default function CartItemRow({ item, selected, disabled, onToggle, onChangeQuantity, onRemove }: CartItemRowProps) {
  const { productId, name, quantity, imageUrl, price, lineAmount } = item
  const reason = reasonOf(item)

  return (
    <li className="flex gap-3 border-b border-(--color-border) py-4">
      <input
        type="checkbox"
        aria-label={`${name} 선택`}
        checked={selected}
        disabled={disabled || item.availability !== 'AVAILABLE'}
        onChange={onToggle}
        className="mt-1 h-4 w-4 shrink-0"
      />
      {item.availability !== 'DISCONTINUED' && (
        <div className="h-20 w-16 shrink-0 overflow-hidden rounded-(--radius-sm) bg-(--color-surface)">
          {imageUrl !== null && <img src={imageUrl} alt="" className="h-full w-full object-cover" />}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1 text-sm">
            {item.availability === 'DISCONTINUED' ? (
              <span className="break-words">{name}</span>
            ) : (
              <Link to={`/products/${productId}`} className="break-words hover:opacity-80">
                {name}
              </Link>
            )}
            {price !== null && <span className="text-(--color-muted)">{formatWon(price)}</span>}
            {reason && <span className="text-red-600">{reason}</span>}
          </div>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${name} 삭제`}
            disabled={disabled}
            onClick={firstClickOnly(onRemove)}
            className="shrink-0"
          >
            삭제
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`${name} 수량 줄이기`}
              disabled={disabled || quantity <= MIN_CART_QUANTITY}
              onClick={() => onChangeQuantity(quantity - 1)}
              className={STEP_BUTTON_CLASS}
            >
              −
            </button>
            <span className="w-8 text-center text-sm font-medium">{quantity}</span>
            <button
              type="button"
              aria-label={`${name} 수량 늘리기`}
              disabled={disabled || quantity >= MAX_CART_QUANTITY}
              onClick={() => onChangeQuantity(quantity + 1)}
              className={STEP_BUTTON_CLASS}
            >
              +
            </button>
          </div>
          {lineAmount !== null && <span className="text-sm font-semibold">{formatWon(lineAmount)}</span>}
        </div>
      </div>
    </li>
  )
}
