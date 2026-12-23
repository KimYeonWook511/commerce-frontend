import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { v4 as uuidv4 } from 'uuid'
import { PaymentError, type PaymentStart } from '../../api/payments'
import { useStartPayment } from '../../hooks/usePayments'
import { usePaymentApprovalStore } from '../../store/paymentApprovalStore'
import { type OrderSheetState, type PaymentResultState } from '../order/orderSheet'
import { paymentResultPath } from './paths'

/** 이 거절을 받으면 새 결제 멱등 키로 한 번만 저절로 다시 보낸다. */
const RESEND_ONCE_CODES: readonly string[] = ['PAYMENT_IDEMPOTENCY_KEY_CONFLICT', 'PAYMENT_PG_NOT_SUPPORTED']

export interface ActionNotice {
  message: string
  link?: { label: string; to: string }
}

const ORDERS_LINK = { label: '주문 내역', to: '/orders' }
const PRODUCTS_LINK = { label: '상품 목록', to: '/' }

const REJECTION_NOTICES: Record<string, ActionNotice> = {
  ORDER_NOT_FOUND: { message: '주문을 찾을 수 없습니다.', link: ORDERS_LINK },
  ORDER_ALREADY_PAID: { message: '이미 결제된 주문입니다.', link: ORDERS_LINK },
  PAYMENT_RESULT_PENDING: { message: '결제 결과를 확인하고 있습니다.', link: ORDERS_LINK },
  ORDER_NOT_PAYABLE: { message: '이 주문은 더 결제할 수 없습니다. 상품을 다시 주문해 주세요.', link: PRODUCTS_LINK },
}

const INVALID_NOTICE: ActionNotice = { message: '요청을 처리할 수 없습니다.' }
const UNKNOWN_NOTICE: ActionNotice = { message: '결제를 시작했는지 확인하지 못했습니다.', link: ORDERS_LINK }
const AUTH_FAILED_NOTICE: ActionNotice = { message: '결제 인증에 실패했습니다. 다시 결제해 주세요.' }

/** 결제사가 받는 상품 이름의 최대 길이 */
const ORDER_NAME_MAX_LENGTH = 100

/** 이모지처럼 `length`가 2 이상인 글자를 중간에서 자르지 않고 줄인다. */
function truncate(text: string, maxLength: number) {
  if (text.length <= maxLength) return text
  let result = ''
  for (const { segment } of new Intl.Segmenter('ko').segment(text)) {
    if (result.length + segment.length > maxLength) break
    result += segment
  }
  return result
}

/** 결제창에 보일 상품 이름이다. */
export const orderNameOf = (productNames: string[]) =>
  truncate(
    productNames.length > 1 ? `${productNames[0]} 외 ${productNames.length - 1}건` : (productNames[0] ?? ''),
    ORDER_NAME_MAX_LENGTH,
  )

export interface PaymentTarget {
  orderId: number
  /** 결제창에 보일 상품 이름 */
  orderName: string
  /** 결제할 수 없게 되면 다시 주문할 이 주문의 상품·수량·주문 경로 */
  reorder: OrderSheetState
}

export interface OpenCheckout extends PaymentTarget {
  paymentNumber: string
  /** 결제 시작 응답의 결제 금액(원) */
  amount: number
}

/**
 * 결제 시작을 보내 mock 결제창을 열고 결제창의 결과를 처리한다. 결제 화면, 다시 결제하는 부분, 주문서가 함께 쓴다.
 * 결제 시작의 결과를 모른 뒤 같은 주문을 다시 결제하면 같은 결제 멱등 키로, 결제할 주문이 앞과 다르면 새 결제 멱등 키로 보낸다.
 */
export function usePaymentStarter() {
  const navigate = useNavigate()
  const { mutateAsync, rejectedCode, isResultUnknown, keepIdempotencyKey } = useStartPayment()
  /** 마지막 결제 시작에 실은 주문 번호와 결제 멱등 키 */
  const sentRef = useRef<{ orderId: number; idempotencyKey: string } | null>(null)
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

  const open = (target: PaymentTarget, started: PaymentStart) => {
    if (started.status !== 'READY') {
      navigate(paymentResultPath(target.orderId, started.paymentNumber))
      return
    }
    // 쓰지 못해도 연다. 그러면 인증 뒤 승인 요청을 저절로 보내지 않는다.
    usePaymentApprovalStore.getState().markToSend(started.paymentNumber, target.orderId)
    setCheckout({ ...target, paymentNumber: started.paymentNumber, amount: started.amount })
  }

  const send = async (target: PaymentTarget, idempotencyKey: string, resendsLeft: number): Promise<string | null> => {
    sentRef.current = { orderId: target.orderId, idempotencyKey }
    try {
      const started = await mutateAsync({ orderId: target.orderId, provider: 'TOSSPAYMENTS', idempotencyKey })
      // 응답을 기다리는 동안 화면을 떠났으면 결제창을 열지 않는다.
      if (mountedRef.current) open(target, started)
      return null
    } catch (error) {
      const code = error instanceof PaymentError ? error.code : null
      if (mountedRef.current && resendsLeft > 0 && code !== null && RESEND_ONCE_CODES.includes(code)) {
        return send(target, uuidv4(), resendsLeft - 1)
      }
      return code
    }
  }

  /** 결제 시작을 보낸다. 거절됐으면 그 `code`를, 아니면 `null`을 돌려준다. 처리하는 동안 다시 부르면 보내지 않는다. */
  const start = async (target: PaymentTarget): Promise<string | null> => {
    if (busyRef.current) return null
    busyRef.current = true
    setBusy(true)
    setAuthFailed(false)
    const sent = sentRef.current
    const idempotencyKey =
      keepIdempotencyKey && sent !== null && sent.orderId === target.orderId ? sent.idempotencyKey : uuidv4()
    try {
      return await send(target, idempotencyKey, 1)
    } finally {
      busyRef.current = false
      if (mountedRef.current) setBusy(false)
    }
  }

  const authenticate = (paymentKey: string) => {
    if (!checkout) return
    authenticatedRef.current = checkout.paymentNumber
    setCheckout(null)
    const search = new URLSearchParams({ paymentKey, amount: String(checkout.amount) })
    // 서버는 결제할 수 없게 된 주문의 상품을 다시 주지 않아, 결제 결과 화면의 다시 주문하기에 쓸 상품을 함께 넘긴다.
    const state: PaymentResultState = { reorder: checkout.reorder }
    navigate(`${paymentResultPath(checkout.orderId, checkout.paymentNumber)}?${search}`, { state })
  }

  const failAuth = () => {
    setCheckout(null)
    setAuthFailed(true)
  }

  const close = () => setCheckout(null)

  let notice: ActionNotice | null = null
  if (!busy) {
    if (authFailed) notice = AUTH_FAILED_NOTICE
    else if (rejectedCode) notice = REJECTION_NOTICES[rejectedCode] ?? INVALID_NOTICE
    else if (isResultUnknown) notice = UNKNOWN_NOTICE
  }

  return {
    start,
    /** 결제 시작 응답을 기다리고 있다 */
    busy,
    /** 떠 있는 결제창. 없으면 `null`이다 */
    checkout,
    authenticate,
    failAuth,
    close,
    /** 마지막 결제 시작의 거절 `code` */
    rejectedCode,
    /** 결제 화면에 보일 안내. 처리하는 동안은 `null`이다 */
    notice,
  }
}
