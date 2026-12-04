import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { v4 as uuidv4 } from 'uuid'
import { type InProgressOrder } from '../../api/orders'
import { PaymentError, type PaymentStart } from '../../api/payments'
import { useStartPayment } from '../../hooks/usePayments'
import { usePaymentApprovalStore } from '../../store/paymentApprovalStore'
import Button from '../ui/Button'
import MockCheckout from './MockCheckout'
import { paymentResultPath } from './paths'

/** 이 거절을 받으면 새 결제 멱등 키로 한 번만 저절로 다시 보낸다. */
const RESEND_ONCE_CODES: readonly string[] = ['PAYMENT_IDEMPOTENCY_KEY_CONFLICT', 'PAYMENT_PG_NOT_SUPPORTED']

/** 이 거절을 받으면 이 주문을 다시 결제하게 하지 않는다. */
const BUTTON_HIDDEN_CODES: readonly string[] = ['ORDER_NOT_FOUND', 'ORDER_ALREADY_PAID', 'ORDER_NOT_PAYABLE']

interface Notice {
  message: string
  link?: { label: string; to: string }
}

const ORDERS_LINK = { label: '주문 내역', to: '/orders' }
const PRODUCTS_LINK = { label: '상품 목록', to: '/' }

const REJECTION_NOTICES: Record<string, Notice> = {
  ORDER_NOT_FOUND: { message: '주문을 찾을 수 없습니다.', link: ORDERS_LINK },
  ORDER_ALREADY_PAID: { message: '이미 결제된 주문입니다.', link: ORDERS_LINK },
  PAYMENT_RESULT_PENDING: { message: '결제 결과를 확인하고 있습니다.', link: ORDERS_LINK },
  ORDER_NOT_PAYABLE: { message: '이 주문은 더 결제할 수 없습니다. 상품을 다시 주문해 주세요.', link: PRODUCTS_LINK },
}

const INVALID_NOTICE: Notice = { message: '요청을 처리할 수 없습니다.' }
const UNKNOWN_NOTICE: Notice = { message: '결제를 시작했는지 확인하지 못했습니다.', link: ORDERS_LINK }
const AUTH_FAILED_NOTICE: Notice = { message: '결제 인증에 실패했습니다. 다시 결제해 주세요.' }

const orderNameOf = ({ items }: InProgressOrder) =>
  items.length > 1 ? `${items[0].productName} 외 ${items.length - 1}건` : (items[0]?.productName ?? '')

interface OpenCheckout {
  paymentNumber: string
  amount: number
}

interface PaymentStarterProps {
  order: InProgressOrder
  /** 결제하기 버튼의 이름 */
  label: string
  /** 결제 시작 응답을 기다리거나 결제창이 떠 있는지가 바뀔 때 부른다 */
  onActiveChange?: (active: boolean) => void
}

/**
 * 결제 부품. 결제 멱등 키를 들고 결제 시작을 보내 결제창을 열고, 결제 시작의 거부를 버튼 가까이에 안내한다.
 * 다른 주문에 쓰려면 새로 만든다(`key`에 주문 번호를 준다). 앞 주문의 결제 멱등 키를 쓰지 않으려는 것이다.
 */
export default function PaymentStarter({ order, label, onActiveChange }: PaymentStarterProps) {
  const navigate = useNavigate()
  const { mutateAsync, rejectedCode, isResultUnknown, keepIdempotencyKey } = useStartPayment()
  const idempotencyKeyRef = useRef<string | null>(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(false)
  /** 인증을 마쳐 승인 요청을 보낼 결제 번호. 이 결제의 보낼 차례 기록은 지우지 않는다 */
  const authenticatedRef = useRef<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [checkout, setCheckout] = useState<OpenCheckout | null>(null)
  const [authFailed, setAuthFailed] = useState(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const active = busy || checkout !== null
  useEffect(() => {
    onActiveChange?.(active)
  }, [active, onActiveChange])

  // 결제창이 인증 성공 없이 닫히면(닫기, 인증 실패, 뒤로 가기로 화면을 떠남) 보낼 차례를 지운다.
  useEffect(() => {
    if (!checkout) return
    const { paymentNumber } = checkout
    return () => {
      if (authenticatedRef.current === paymentNumber) return
      const store = usePaymentApprovalStore.getState()
      if (store.getRecord(paymentNumber)?.state === 'TO_SEND') store.clear(paymentNumber)
    }
  }, [checkout])

  const open = (started: PaymentStart) => {
    if (started.status !== 'READY') {
      navigate(paymentResultPath(order.orderId, started.paymentNumber))
      return
    }
    // 쓰지 못해도 연다. 그러면 인증 뒤 승인 요청을 저절로 보내지 않는다.
    usePaymentApprovalStore.getState().markToSend(started.paymentNumber)
    setCheckout({ paymentNumber: started.paymentNumber, amount: started.amount })
  }

  const send = async (idempotencyKey: string, resendsLeft: number): Promise<void> => {
    idempotencyKeyRef.current = idempotencyKey
    try {
      const started = await mutateAsync({ orderId: order.orderId, provider: 'TOSSPAYMENTS', idempotencyKey })
      // 응답을 기다리는 동안 화면을 떠났으면 결제창을 열지 않는다.
      if (mountedRef.current) open(started)
    } catch (error) {
      if (!mountedRef.current || resendsLeft === 0) return
      if (error instanceof PaymentError && RESEND_ONCE_CODES.includes(error.code)) {
        await send(uuidv4(), resendsLeft - 1)
      }
    }
  }

  const handleStart = () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setAuthFailed(false)
    const idempotencyKey = keepIdempotencyKey && idempotencyKeyRef.current ? idempotencyKeyRef.current : uuidv4()
    void send(idempotencyKey, 1).finally(() => {
      busyRef.current = false
      if (mountedRef.current) setBusy(false)
    })
  }

  const handleAuthenticated = (paymentKey: string) => {
    if (!checkout) return
    authenticatedRef.current = checkout.paymentNumber
    setCheckout(null)
    const search = new URLSearchParams({ paymentKey, amount: String(checkout.amount) })
    navigate(`${paymentResultPath(order.orderId, checkout.paymentNumber)}?${search}`)
  }

  const handleAuthFailed = () => {
    setCheckout(null)
    setAuthFailed(true)
  }

  let notice: Notice | null = null
  if (!busy) {
    if (authFailed) notice = AUTH_FAILED_NOTICE
    else if (rejectedCode) notice = REJECTION_NOTICES[rejectedCode] ?? INVALID_NOTICE
    else if (isResultUnknown) notice = UNKNOWN_NOTICE
  }
  const hidesButton = !busy && rejectedCode !== null && BUTTON_HIDDEN_CODES.includes(rejectedCode)

  return (
    <div className="flex flex-col gap-3">
      {notice && (
        <div role="alert" className="rounded-(--radius-md) bg-(--color-surface) p-4 text-sm">
          <p>{notice.message}</p>
          {notice.link && (
            <Link to={notice.link.to} className="mt-2 inline-block font-medium underline">
              {notice.link.label}
            </Link>
          )}
        </div>
      )}
      {!hidesButton && (
        <Button size="lg" className="w-full" loading={busy} disabled={checkout !== null} onClick={handleStart}>
          {label}
        </Button>
      )}
      {checkout && (
        <MockCheckout
          orderName={orderNameOf(order)}
          amount={checkout.amount}
          onAuthenticated={handleAuthenticated}
          onAuthFailed={handleAuthFailed}
          onClose={() => setCheckout(null)}
        />
      )}
    </div>
  )
}
