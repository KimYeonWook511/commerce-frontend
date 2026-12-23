import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { v4 as uuidv4 } from 'uuid'
import { PaymentError, type PaymentStart } from '../../api/payments'
import { useStartPayment } from '../../hooks/usePayments'
import { usePaymentApprovalStore } from '../../store/paymentApprovalStore'
import { authFailureMessage } from './authFailure'
import { paymentPagePath, paymentResultPath } from './paths'
import { hasTossClientKey, openTossPaymentWindow, type PaymentWindowClosed } from './tossPaymentWindow'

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
const OPEN_FAILED_NOTICE: ActionNotice = { message: '결제창을 열지 못했습니다. 다시 결제해 주세요.' }
/** 클라이언트 키가 비어 있어 결제창을 열 수 없을 때의 안내 */
export const CANNOT_OPEN_NOTICE: ActionNotice = { message: '지금은 결제를 열 수 없습니다.' }

/** 결제사의 실패 코드에 맞춘 안내. 구매자가 스스로 그만뒀으면 `null`이다. */
export const authFailureNoticeOf = (code: string | null): ActionNotice | null => {
  const message = authFailureMessage(code)
  return message === null ? null : { message }
}

const closedNoticeOf = (closed: PaymentWindowClosed): ActionNotice | null => {
  switch (closed.reason) {
    case 'CANCELED':
      return null
    case 'OPEN_FAILED':
      return OPEN_FAILED_NOTICE
    case 'REQUEST_FAILED':
      return authFailureNoticeOf(closed.code)
  }
}

/** 결제사가 구매자를 돌려보낼 전체 주소 */
const absoluteUrl = (path: string) => new URL(path, window.location.origin).href

/** 결제창이 인증 없이 끝난 결제의 보낼 차례만 지운다. */
const clearToSend = (paymentNumber: string) => {
  const store = usePaymentApprovalStore.getState()
  if (store.getRecord(paymentNumber)?.state === 'TO_SEND') store.clear(paymentNumber)
}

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
}

/** `starting`은 결제 시작을 보내고 결제창을 여는 중, `open`은 결제창이 떠 있음이다. */
type Phase = 'idle' | 'starting' | 'open'

/**
 * 결제 시작을 보내 토스페이먼츠 결제창을 연다. 결제 화면, 다시 결제하는 부분, 주문서가 함께 쓴다.
 * 인증을 마치거나 결제사가 실패로 돌려보내면 페이지가 옮겨 가므로, 여기서는 페이지가 넘어가지 않고 끝난 것만 처리한다.
 * 결제 시작의 결과를 모른 뒤 같은 주문을 다시 결제하면 같은 결제 멱등 키로, 결제할 주문이 앞과 다르면 새 결제 멱등 키로 보낸다.
 * `initialNotice`는 결제하기를 누르기 전까지 보일 안내다.
 */
export function usePaymentStarter(initialNotice: ActionNotice | null = null) {
  const navigate = useNavigate()
  const { mutateAsync, rejectedCode, isResultUnknown, keepIdempotencyKey } = useStartPayment()
  /** 마지막 결제 시작에 실은 주문 번호와 결제 멱등 키 */
  const sentRef = useRef<{ orderId: number; idempotencyKey: string } | null>(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(false)
  /** 여는 중이거나 떠 있는 결제창을 없애고 보낼 차례를 지운다 */
  const discardWindowRef = useRef<(() => void) | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  /** 결제 시작의 거절이 아닌 안내 */
  const [windowNotice, setWindowNotice] = useState(initialNotice)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      discardWindowRef.current?.()
      discardWindowRef.current = null
    }
  }, [])

  const finish = () => {
    busyRef.current = false
    if (mountedRef.current) setPhase('idle')
  }

  const open = ({ orderId, orderName }: PaymentTarget, { paymentNumber, status, amount }: PaymentStart) => {
    if (status !== 'READY') {
      // 화면을 떠나므로 결제하기를 다시 풀지 않는다.
      navigate(paymentResultPath(orderId, paymentNumber))
      return
    }
    // 쓰지 못해도 연다. 그러면 인증 뒤 승인 요청을 저절로 보내지 않는다.
    usePaymentApprovalStore.getState().markToSend(paymentNumber, orderId)
    const close = openTossPaymentWindow(
      {
        paymentNumber,
        amount,
        orderName,
        successUrl: absoluteUrl(paymentResultPath(orderId, paymentNumber)),
        failUrl: absoluteUrl(paymentPagePath(orderId)),
      },
      {
        onOpened: () => setPhase('open'),
        onClosed: (closed) => {
          discardWindowRef.current = null
          clearToSend(paymentNumber)
          setWindowNotice(closedNoticeOf(closed))
          finish()
        },
      },
    )
    discardWindowRef.current = () => {
      close()
      clearToSend(paymentNumber)
    }
  }

  const send = async (target: PaymentTarget, idempotencyKey: string, resendsLeft: number): Promise<string | null> => {
    sentRef.current = { orderId: target.orderId, idempotencyKey }
    let started
    try {
      started = await mutateAsync({ orderId: target.orderId, provider: 'TOSSPAYMENTS', idempotencyKey })
    } catch (error) {
      const code = error instanceof PaymentError ? error.code : null
      if (mountedRef.current && resendsLeft > 0 && code !== null && RESEND_ONCE_CODES.includes(code)) {
        return send(target, uuidv4(), resendsLeft - 1)
      }
      finish()
      return code
    }
    // 응답을 기다리는 동안 화면을 떠났으면 결제창을 열지 않는다.
    if (mountedRef.current) open(target, started)
    return null
  }

  /**
   * 결제 시작을 보내고 결제창을 연다. 결제 시작이 거절됐으면 그 `code`를, 아니면 `null`을 돌려준다.
   * 처리하는 동안이나 결제창이 떠 있는 동안 다시 부르면 보내지 않는다.
   */
  const start = async (target: PaymentTarget): Promise<string | null> => {
    if (busyRef.current) return null
    if (!hasTossClientKey()) {
      setWindowNotice(CANNOT_OPEN_NOTICE)
      return null
    }
    busyRef.current = true
    setPhase('starting')
    setWindowNotice(null)
    const sent = sentRef.current
    const idempotencyKey =
      keepIdempotencyKey && sent !== null && sent.orderId === target.orderId ? sent.idempotencyKey : uuidv4()
    return send(target, idempotencyKey, 1)
  }

  let notice: ActionNotice | null = null
  if (phase === 'idle') {
    if (windowNotice) notice = windowNotice
    else if (rejectedCode) notice = REJECTION_NOTICES[rejectedCode] ?? INVALID_NOTICE
    else if (isResultUnknown) notice = UNKNOWN_NOTICE
  }

  return {
    start,
    phase,
    /** 마지막 결제 시작의 거절 `code` */
    rejectedCode,
    /** 결제하기 위에 보일 안내. 처리하는 동안과 결제창이 떠 있는 동안은 `null`이다 */
    notice,
  }
}
