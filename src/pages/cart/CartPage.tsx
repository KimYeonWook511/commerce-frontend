import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CartError, type Cart, type CartItem, type CartRejectionCode } from '../../api/cart'
import CartItemRow from '../../components/cart/CartItemRow'
import { firstClickOnly } from '../../components/cart/firstClickOnly'
import PageLayout from '../../components/layout/PageLayout'
import { formatWon } from '../../components/order/orderHistoryFormat'
import { ORDER_SHEET_PATH, type OrderSheetState } from '../../components/order/orderSheet'
import ActionNoticeAlert from '../../components/payment/ActionNoticeAlert'
import Button from '../../components/ui/Button'
import EmptyState from '../../components/ui/EmptyState'
import Spinner from '../../components/ui/Spinner'
import {
  useCart,
  useChangeCartItemQuantity,
  useIsCartChanging,
  useRemoveCartItems,
  type CartChangeOutcome,
} from '../../hooks/useCart'
import { useAuthStore } from '../../store/authStore'

const REJECTED_MESSAGES: Record<CartRejectionCode<'changeQuantity' | 'remove'>, string> = {
  INVALID_REQUEST: '요청이 잘못됐습니다.',
  CART_QUANTITY_OUT_OF_RANGE: '한 상품은 1개에서 99개까지 담을 수 있습니다.',
  CART_ITEM_NOT_FOUND: '장바구니에 없는 상품입니다.',
}

const CHANGE_UNKNOWN_MESSAGE = '바뀌었는지 확인하지 못했습니다. 지금 장바구니를 확인해 주세요.'
const REMOVE_UNKNOWN_MESSAGE = '지워졌는지 확인하지 못했습니다. 지금 장바구니를 확인해 주세요.'

const isAvailable = (item: CartItem): item is CartItem & { availability: 'AVAILABLE' } => item.availability === 'AVAILABLE'

const idsOf = (items: CartItem[]) => items.map(({ productId }) => productId)

interface RemoveControlsProps {
  items: CartItem[]
  selectedItems: CartItem[]
  disabled: boolean
  /** 지울지 묻는 상품 번호다. 묻지 않으면 `null`이다 */
  confirmingIds: number[] | null
  onAsk: (productIds: number[] | null) => void
  onRemove: (productIds: number[]) => void
}

function RemoveControls({ items, selectedItems, disabled, confirmingIds, onAsk, onRemove }: RemoveControlsProps) {
  if (confirmingIds) {
    return (
      <div role="group" aria-label="삭제 확인" className="flex flex-wrap items-center justify-end gap-2">
        <p className="text-sm">상품 {confirmingIds.length}개를 장바구니에서 지울까요?</p>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={disabled} onClick={() => onAsk(null)}>
            돌아가기
          </Button>
          <Button size="sm" disabled={disabled} onClick={firstClickOnly(() => onRemove(confirmingIds))}>
            지우기
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex gap-2">
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled || selectedItems.length === 0}
        onClick={() => onAsk(idsOf(selectedItems))}
      >
        고른 상품 삭제
      </Button>
      <Button variant="secondary" size="sm" disabled={disabled} onClick={() => onAsk(idsOf(items))}>
        비우기
      </Button>
    </div>
  )
}

interface CartContentsProps {
  cart: Cart
  /** 구매자가 푼 상품 번호 */
  deselectedIds: ReadonlySet<number>
  onDeselect: (productIds: ReadonlySet<number>) => void
  confirmingIds: number[] | null
  onAskRemove: (productIds: number[] | null) => void
  onChangeQuantity: (productId: number, quantity: number) => void
  onRemove: (productIds: number[]) => void
}

function CartContents({
  cart: { items },
  deselectedIds,
  onDeselect,
  confirmingIds,
  onAskRemove,
  onChangeQuantity,
  onRemove,
}: CartContentsProps) {
  const navigate = useNavigate()
  const isChanging = useIsCartChanging()
  const memberId = useAuthStore((state) => state.user?.memberId)

  const availableItems = items.filter(isAvailable)
  const selectedItems = availableItems.filter(({ productId }) => !deselectedIds.has(productId))
  const allSelected = availableItems.length > 0 && selectedItems.length === availableItems.length
  const total = selectedItems.reduce((sum, { lineAmount }) => sum + lineAmount, 0)

  /** 고른 것으로 하려면 푼 상품에서 빼고, 푼 것으로 하려면 더한다. */
  const setSelected = (productIds: number[], selected: boolean) => {
    const next = new Set(deselectedIds)
    for (const productId of productIds) {
      if (selected) next.delete(productId)
      else next.add(productId)
    }
    onDeselect(next)
  }

  const handleOrder = () => {
    if (memberId === undefined) return
    const sheet: OrderSheetState = {
      items: selectedItems.map(({ productId, quantity }) => ({ productId, quantity })),
      orderSource: 'CART',
      memberId,
    }
    navigate(ORDER_SHEET_PATH, { state: sheet })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--color-border) pb-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allSelected}
            disabled={isChanging || availableItems.length === 0}
            onChange={() => setSelected(idsOf(availableItems), !allSelected)}
            className="h-4 w-4"
          />
          전체 선택
        </label>
        <RemoveControls
          items={items}
          selectedItems={selectedItems}
          disabled={isChanging}
          confirmingIds={confirmingIds}
          onAsk={onAskRemove}
          onRemove={onRemove}
        />
      </div>

      <ul>
        {items.map((item) => {
          const { productId } = item
          const selected = isAvailable(item) && !deselectedIds.has(productId)
          return (
            <CartItemRow
              key={productId}
              item={item}
              selected={selected}
              disabled={isChanging}
              onToggle={() => setSelected([productId], !selected)}
              onChangeQuantity={(quantity) => onChangeQuantity(productId, quantity)}
              onRemove={() => onRemove([productId])}
            />
          )
        })}
      </ul>

      <div className="flex flex-col gap-3">
        <p className="flex justify-between text-sm">
          <span>고른 상품</span>
          <span>{selectedItems.length}개</span>
        </p>
        <p className="flex justify-between font-semibold">
          <span>합계</span>
          <span>{formatWon(total)}</span>
        </p>
        <Button size="lg" className="w-full" disabled={isChanging || selectedItems.length === 0} onClick={handleOrder}>
          주문하기
        </Button>
      </div>
    </div>
  )
}

function CartSection() {
  const cart = useCart()
  const changeQuantity = useChangeCartItemQuantity()
  const removeItems = useRemoveCartItems()
  // 다시 불러오는 동안 목록이 내려가도 남도록 여기 둔다.
  const [deselectedIds, setDeselectedIds] = useState<ReadonlySet<number>>(new Set())
  const [confirmingIds, setConfirmingIds] = useState<number[] | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [isUnauthorized, setIsUnauthorized] = useState(false)

  if (isUnauthorized) throw new CartError('UNAUTHORIZED')

  // 앞 화면이 받은 값이나 오류를 먼저 보이지 않는다.
  if (cart.isPending || !cart.isFetchedAfterMount || (cart.isError && cart.isFetching)) {
    return (
      <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
        <Spinner />
      </div>
    )
  }
  // 계약에 없는 값은 짐작하지 않고 오류 화면을 보인다. 로그인 필요 응답은 아직 그 밖과 같이 다룬다.
  if (cart.failure && cart.failure.kind !== 'failed') throw cart.error
  if (cart.isError) {
    return (
      <div className="flex flex-col items-center gap-4 py-20 text-center">
        <p className="text-(--color-muted)">장바구니를 불러오지 못했습니다.</p>
        <Button variant="secondary" onClick={() => void cart.refetch()}>
          다시 불러오기
        </Button>
        <Link to="/" className="text-sm font-medium underline">
          상품 목록
        </Link>
      </div>
    )
  }

  const send = async (
    request: () => Promise<CartChangeOutcome<'changeQuantity' | 'remove'>>,
    unknownMessage: string,
  ) => {
    setConfirmingIds(null)
    setNotice(null)
    const outcome = await request()
    if (outcome.kind === 'rejected') setNotice(REJECTED_MESSAGES[outcome.code])
    else if (outcome.kind === 'unknown') setNotice(unknownMessage)
    else if (outcome.kind === 'unauthorized') setIsUnauthorized(true)
  }

  return (
    <div className="flex flex-col gap-4">
      {notice && <ActionNoticeAlert notice={{ message: notice }} />}
      {cart.data.items.length === 0 ? (
        <EmptyState title="장바구니가 비어 있습니다" action={{ label: '상품 목록', href: '/' }} />
      ) : (
        <CartContents
          cart={cart.data}
          deselectedIds={deselectedIds}
          onDeselect={(productIds) => {
            setConfirmingIds(null)
            setDeselectedIds(productIds)
          }}
          confirmingIds={confirmingIds}
          onAskRemove={setConfirmingIds}
          onChangeQuantity={(productId, quantity) =>
            void send(() => changeQuantity({ productId, quantity }), CHANGE_UNKNOWN_MESSAGE)
          }
          onRemove={(productIds) => void send(() => removeItems(productIds), REMOVE_UNKNOWN_MESSAGE)}
        />
      )}
    </div>
  )
}

export default function CartPage() {
  const email = useAuthStore((state) => state.user?.email)

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl">
        <h1 className="mb-6 text-xl font-bold">장바구니</h1>
        {/* 회원이 바뀌면 앞 회원의 고른 상태와 안내를 남기지 않는다. */}
        <CartSection key={email} />
      </div>
    </PageLayout>
  )
}
