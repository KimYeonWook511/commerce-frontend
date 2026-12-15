import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { v4 as uuidv4 } from 'uuid'
import { OrderError, type InProgressOrder } from '../../api/orders'
import { type Product } from '../../api/products'
import PageLayout from '../../components/layout/PageLayout'
import MockOrderSettings from '../../components/order/MockOrderSettings'
import { parseOrderSheetState, type OrderSheetState } from '../../components/order/orderSheet'
import ActionNoticeAlert from '../../components/payment/ActionNoticeAlert'
import MockCheckout from '../../components/payment/MockCheckout'
import OrderSummary from '../../components/payment/OrderSummary'
import { orderNameOf, usePaymentStarter, type ActionNotice } from '../../components/payment/usePaymentStarter'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'
import { useCreateOrder, useInProgressOrder } from '../../hooks/useOrders'
import { useProductsByIds } from '../../hooks/useProducts'

const ORDERS_LINK = { label: '주문 내역', to: '/orders' }
const PRODUCTS_LINK = { label: '상품 목록', to: '/' }

const CREATE_REJECTION_NOTICES: Record<string, ActionNotice> = {
  INVALID_REQUEST: { message: '요청을 처리할 수 없습니다.' },
  ORDER_IDEMPOTENCY_KEY_CONFLICT: { message: '주문하지 못했습니다. 다시 결제하기를 눌러 주세요.' },
  ORDER_PRODUCT_NOT_ORDERABLE: { message: '살 수 없는 상품이 있어 주문하지 못했습니다.', link: PRODUCTS_LINK },
  ORDER_OUT_OF_STOCK: {
    message: '주문하려는 수량만큼 살 수 없는 상품이 있어 주문하지 못했습니다.',
    link: PRODUCTS_LINK,
  },
  ORDER_AMOUNT_CHANGED: { message: '상품 금액이 바뀌었습니다. 바뀐 금액을 확인하고 다시 결제하기를 눌러 주세요.' },
}

const CREATE_UNKNOWN_NOTICE: ActionNotice = {
  message: '주문했는지 확인하지 못했습니다. 주문 내역에서 확인하거나 다시 결제하기를 눌러 주세요.',
  link: ORDERS_LINK,
}
const PAID_NOTICE: ActionNotice = { message: '이미 결제된 주문입니다.', link: ORDERS_LINK }
/** 주문서에서는 다시 주문하기 링크 없이 결제하기로 새로 주문하게 한다 */
const NOT_PAYABLE_NOTICE: ActionNotice = { message: '이 주문은 더 결제할 수 없습니다. 다시 결제하기를 누르면 새로 주문합니다.' }
const PAY_AGAIN_NOTICE: ActionNotice = { message: '다시 결제하기를 눌러 주세요.' }
const IN_PROGRESS_LOAD_FAILED_NOTICE: ActionNotice = { message: '주문 상태를 불러오지 못했습니다.' }

/** 이 결제 시작 거절을 받은 주문은 다시 결제할 수 없어, 다음 주문 생성은 새 주문 멱등 키로 보낸다. */
const RENEW_KEY_START_CODES: readonly string[] = ['ORDER_ALREADY_PAID', 'ORDER_NOT_PAYABLE']

/**
 * 진행 중인 주문을 확인한 결과다. 주문서를 열 때와 진행 중인 주문이 있다는 거부를 받은 뒤의 조회만 이 값을 바꾼다.
 * 주문 생성 뒤 새로 불린 조회처럼 그 밖의 이유로 다시 불린 결과로는 바꾸지 않는다.
 */
type InProgressCheck =
  | { kind: 'opening' }
  | { kind: 'requerying' }
  | { kind: 'none' }
  | { kind: 'requeryFailed' }
  | { kind: 'found'; order: InProgressOrder }

/** 주문 멱등 키와 그 키로 보낸 본 금액. 상품·수량은 주문서에서 바뀌지 않는다 */
interface SentKey {
  idempotencyKey: string
  /** 아직 보내지 않았으면 `null`이다 */
  expectedAmount: number | null
  /** 다음 주문 생성은 새 주문 멱등 키로 보낸다 */
  renew: boolean
}

/** 결제하기 위에 보일 안내. 결제 시작까지 갔으면 결제 부품의 안내를 보인다 */
type SheetNotice = { kind: 'order'; notice: ActionNotice } | { kind: 'payment' }

function Message({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-4 py-20 text-center">
      <p className="text-(--color-muted)">{text}</p>
      <Link to={PRODUCTS_LINK.to} className="text-sm font-medium underline">
        {PRODUCTS_LINK.label}
      </Link>
    </div>
  )
}

function Loading() {
  return (
    <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
      <Spinner />
    </div>
  )
}

function InProgressNotice({ order }: { order: InProgressOrder }) {
  return (
    <section className="flex flex-col gap-4">
      <p role="status" className="font-semibold">
        {order.pendingPaymentNumber ? '결제 결과를 확인하고 있는 주문이 있습니다.' : '결제하지 않은 주문이 있습니다.'}
      </p>
      <OrderSummary order={order} />
    </section>
  )
}

const totalOf = (sheet: OrderSheetState, products: Product[]) =>
  sheet.items.reduce((sum, item, index) => sum + products[index].price * item.quantity, 0)

function OrderSheet({ sheet }: { sheet: OrderSheetState }) {
  const products = useProductsByIds(sheet.items.map((item) => item.productId))
  const opening = useInProgressOrder(true, 'none')
  const requery = useInProgressOrder(false, 'requery')
  const createOrder = useCreateOrder()
  const starter = usePaymentStarter()
  const [check, setCheck] = useState<InProgressCheck>({ kind: 'opening' })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<SheetNotice | null>(null)
  const [initialKey] = useState(() => uuidv4())
  const busyRef = useRef(false)
  const mountedRef = useRef(false)
  /** 이 주문서 화면의 주문 멱등 키. 화면이 그려질 때 만든다 */
  const sentKeyRef = useRef<SentKey>({ idempotencyKey: initialKey, expectedAmount: null, renew: false })

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // 앞서 cache에 남은 결과로 판단하지 않고 이 화면을 연 뒤의 조회를 기다린다. 열 때의 조회가 실패하면 주문서를 연다.
  if (check.kind === 'opening' && opening.isFetchedAfterMount) {
    if (opening.isOther) throw opening.error
    setCheck(!opening.isError && opening.data ? { kind: 'found', order: opening.data } : { kind: 'none' })
  }
  if (check.kind === 'requeryFailed' && requery.isOther) throw requery.error
  // 계약에 없는 값을 받았으면 짐작해 결제창을 열지 않고 오류 화면을 보인다. 로그인 필요 응답은 아직 그 밖과 같이 다룬다.
  if (createOrder.isOther || createOrder.rejectedCode === 'UNAUTHORIZED') throw createOrder.error

  const renewKey = () => {
    sentKeyRef.current.renew = true
  }

  const requeryInProgress = async () => {
    setCheck({ kind: 'requerying' })
    const result = await requery.refetch()
    if (!mountedRef.current) return
    if (result.isError) {
      setCheck({ kind: 'requeryFailed' })
      setNotice({ kind: 'order', notice: IN_PROGRESS_LOAD_FAILED_NOTICE })
    } else if (result.data) {
      setCheck({ kind: 'found', order: result.data })
    } else {
      setCheck({ kind: 'none' })
      setNotice({ kind: 'order', notice: PAY_AGAIN_NOTICE })
    }
  }

  const handleCreateFailure = async (error: unknown) => {
    const code = error instanceof OrderError ? error.code : null
    switch (code) {
      case 'ORDER_IN_PROGRESS':
        await requeryInProgress()
        return
      case 'ORDER_AMOUNT_CHANGED':
        // 바뀐 가격과 합계를 다 받은 뒤에 결제하기를 풀어, 앞 합계로 다시 보내지 않게 한다.
        await products.refetch()
        break
      case 'ORDER_IDEMPOTENCY_KEY_CONFLICT':
        renewKey()
        break
      default:
    }
    if (!mountedRef.current) return
    // 거절이 아니면 재시도로도 결과를 모르는 것이다. 계약에 없는 값이면 화면을 그릴 때 오류 화면으로 간다.
    const rejection = code === null ? undefined : CREATE_REJECTION_NOTICES[code]
    setNotice({ kind: 'order', notice: rejection ?? CREATE_UNKNOWN_NOTICE })
  }

  const pay = async (expectedAmount: number, orderName: string) => {
    const sent = sentKeyRef.current
    const changed = sent.expectedAmount !== null && sent.expectedAmount !== expectedAmount
    const idempotencyKey = sent.renew || changed ? uuidv4() : sent.idempotencyKey
    sentKeyRef.current = { idempotencyKey, expectedAmount, renew: false }

    let created
    try {
      created = await createOrder.mutateAsync({
        body: { items: sheet.items, expectedAmount, orderSource: sheet.orderSource },
        idempotencyKey,
      })
    } catch (error) {
      await handleCreateFailure(error)
      return
    }
    if (!mountedRef.current) return

    if (created.status === 'PAID') {
      renewKey()
      setNotice({ kind: 'order', notice: PAID_NOTICE })
      return
    }
    if (created.status === 'CANCELED') {
      renewKey()
      setNotice({ kind: 'order', notice: NOT_PAYABLE_NOTICE })
      return
    }
    setNotice({ kind: 'payment' })
    const startCode = await starter.start({ orderId: created.orderId, orderName })
    if (startCode !== null && RENEW_KEY_START_CODES.includes(startCode)) renewKey()
  }

  const handlePay = (expectedAmount: number, orderName: string) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setNotice(null)
    if (check.kind === 'requeryFailed') setCheck({ kind: 'none' })
    void pay(expectedAmount, orderName).finally(() => {
      busyRef.current = false
      if (mountedRef.current) setBusy(false)
    })
  }

  if (check.kind === 'opening' || check.kind === 'requerying') return <Loading />
  if (check.kind === 'found') return <InProgressNotice order={check.order} />
  if (products.isNotFound) return <Message text="상품을 찾을 수 없습니다." />
  // 다시 조회가 실패해도 TanStack Query는 앞서 받은 상품을 남겨 두므로 실패부터 본다.
  if (products.isError) return <Message text="상품을 불러오지 못했습니다." />
  if (!products.products) return <Loading />

  const loaded = products.products
  const total = totalOf(sheet, loaded)
  let shownNotice: ActionNotice | null = null
  if (notice?.kind === 'order') shownNotice = notice.notice
  else if (notice?.kind === 'payment' && starter.notice) {
    shownNotice = starter.rejectedCode === 'ORDER_NOT_PAYABLE' ? NOT_PAYABLE_NOTICE : starter.notice
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-(--radius-lg) border border-(--color-border) p-5">
        <ul className="flex flex-col gap-3">
          {sheet.items.map((item, index) => {
            const product = loaded[index]
            return (
              <li key={item.productId} className="flex justify-between gap-4 text-sm">
                <div className="flex flex-col gap-0.5">
                  <span>{product.name}</span>
                  <span className="text-(--color-muted)">
                    {product.price.toLocaleString()}원 × {item.quantity}
                  </span>
                </div>
                <span>{(product.price * item.quantity).toLocaleString()}원</span>
              </li>
            )
          })}
        </ul>
        <div className="mt-4 flex justify-between border-t border-(--color-border) pt-3 font-semibold">
          <span>합계</span>
          <span>{total.toLocaleString()}원</span>
        </div>
      </section>

      <MockOrderSettings />

      <div className="flex flex-col gap-3">
        {shownNotice && <ActionNoticeAlert notice={shownNotice} />}
        <Button
          size="lg"
          className="w-full"
          loading={busy}
          disabled={starter.checkout !== null}
          onClick={() => handlePay(total, orderNameOf(loaded.map((product) => product.name)))}
        >
          결제하기
        </Button>
      </div>

      {starter.checkout && (
        <MockCheckout
          orderName={starter.checkout.orderName}
          amount={starter.checkout.amount}
          onAuthenticated={starter.authenticate}
          onAuthFailed={starter.failAuth}
          onClose={starter.close}
        />
      )}
    </div>
  )
}

/** 주문할 상품·수량·주문 경로는 방문 기록의 state로 받는다. */
export default function OrderSheetPage() {
  const location = useLocation()
  const sheet = parseOrderSheetState(location.state)

  return (
    <PageLayout>
      <div className="mx-auto max-w-xl">
        <h1 className="mb-6 text-xl font-bold">주문서</h1>
        {/* 방문 기록 항목마다 새로 그려 새 주문 멱등 키를 쓴다. */}
        {sheet ? (
          <OrderSheet key={location.key} sheet={sheet} />
        ) : (
          <Message text="주문할 상품이 없습니다." />
        )}
      </div>
    </PageLayout>
  )
}
