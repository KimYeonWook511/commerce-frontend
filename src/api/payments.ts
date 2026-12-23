import { LoginError, type RequestAsMemberOptions } from './client'
import { MalformedResponseError } from './errors'
import { requestData } from './memberRequest'

export const PAYMENT_STATUSES = ['READY', 'PENDING', 'SUCCEEDED', 'FAILED', 'REJECTED', 'EXPIRED'] as const

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

export type PaymentProvider = 'TOSSPAYMENTS'

export interface PaymentStartRequest {
  orderId: number
  provider: PaymentProvider
}

export interface PaymentApproveRequest {
  paymentKey: string
  /** 결제창 금액(원) */
  amount: number
}

/** 거절 사유는 `FAILED`에만, 돌려줄 금액은 `REJECTED`에만 있다. */
export type Payment =
  | { paymentNumber: string; status: 'READY' | 'PENDING' | 'SUCCEEDED' | 'EXPIRED' }
  | { paymentNumber: string; status: 'FAILED'; failureReason?: string }
  | { paymentNumber: string; status: 'REJECTED'; refundAmount: number }

/** `amount`는 결제 금액(원)이다. */
export type PaymentStart = Payment & { amount: number }

export const PAYMENT_ERROR_CODES = {
  start: [
    'UNAUTHORIZED',
    'INVALID_REQUEST',
    'PAYMENT_PG_NOT_SUPPORTED',
    'ORDER_NOT_FOUND',
    'PAYMENT_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_ALREADY_PAID',
    'PAYMENT_RESULT_PENDING',
    'ORDER_NOT_PAYABLE',
    'INTERNAL_ERROR',
  ],
  approve: [
    'UNAUTHORIZED',
    'INVALID_REQUEST',
    'PAYMENT_NOT_FOUND',
    'ORDER_NOT_PAYABLE',
    'PAYMENT_ATTEMPT_CLOSED',
    'PAYMENT_PG_UNAVAILABLE',
    'INTERNAL_ERROR',
  ],
  get: ['UNAUTHORIZED', 'PAYMENT_NOT_FOUND', 'INTERNAL_ERROR'],
} as const

export type PaymentRequestKind = keyof typeof PAYMENT_ERROR_CODES

export type PaymentErrorCode<R extends PaymentRequestKind> = (typeof PAYMENT_ERROR_CODES)[R][number]

/** 서버가 `code`를 실어 거절한 응답이다. 응답을 못 받은 것은 이 오류가 아니다. 메시지는 console에 남아 `code`를 넣지 않는다. */
export class PaymentError extends Error {
  readonly code: string

  constructor(code: string, message = '결제 요청이 거절됐습니다') {
    super(message)
    this.name = 'PaymentError'
    this.code = code
  }
}

type SendOptions = Pick<RequestAsMemberOptions, 'isWanted'>

const toPaymentError = (code: string) => new PaymentError(code)

/** 결제 번호는 주소에서 읽은 값일 수 있어 다른 경로가 되지 않게 바꾼다. */
const paymentPath = (paymentNumber: string) => `/payments/${encodeURIComponent(paymentNumber)}`

export const startPayment = async (
  memberId: number,
  body: PaymentStartRequest,
  idempotencyKey: string,
  { isWanted }: SendOptions = {},
): Promise<PaymentStart> => {
  const data = await requestData(
    memberId,
    { method: 'post', url: '/payments', data: body, headers: { 'Idempotency-Key': idempotencyKey } },
    { successStatus: 200, toError: toPaymentError, resend: true, isWanted },
  )
  const start = parsePaymentStart(data)
  if (!start) throw new MalformedResponseError()
  return start
}

/** 구매자가 고를 때만 다시 나가도록 `UNAUTHORIZED`를 받아도 다시 보내지 않는다. */
export const approvePayment = async (
  memberId: number,
  paymentNumber: string,
  body: PaymentApproveRequest,
): Promise<Payment> => {
  const data = await requestData(
    memberId,
    { method: 'post', url: `${paymentPath(paymentNumber)}/approve`, data: body },
    { successStatus: 200, toError: toPaymentError, resend: false },
  )
  const payment = parseApprovedPayment(data, paymentNumber)
  if (!payment) throw new MalformedResponseError()
  return payment
}

export const getPayment = async (memberId: number, paymentNumber: string): Promise<Payment> => {
  const data = await requestData(
    memberId,
    { url: paymentPath(paymentNumber) },
    { successStatus: 200, toError: toPaymentError, resend: true },
  )
  const payment = parsePayment(data, paymentNumber)
  if (!payment) throw new MalformedResponseError()
  return payment
}

/** 다른 요청에만 있는 `code`도 그 요청에는 계약에 없는 `code`다. */
export const isContractErrorCode = <R extends PaymentRequestKind>(
  request: R,
  code: string,
): code is PaymentErrorCode<R> => (PAYMENT_ERROR_CODES[request] as readonly string[]).includes(code)

/** 모양이 어긋나면 `null`이다. 결제창을 열지 않고 응답을 못 받은 것과 같이 같은 결제 멱등 키로 다시 보낸다. */
export const parsePaymentStart = (data: unknown): PaymentStart | null => {
  if (!isRecord(data) || typeof data.paymentNumber !== 'string' || data.paymentNumber === '') return null
  if (!Number.isSafeInteger(data.amount) || (data.amount as number) <= 0) return null
  const payment = toPayment(data)
  return payment && { ...payment, amount: data.amount as number }
}

/** 결제 상태 조회의 성공 응답이다. 모양이 어긋나거나 결제 번호가 요청한 것과 다르면 `null`이다. */
export const parsePayment = (data: unknown, paymentNumber: string): Payment | null => {
  if (!isRecord(data) || data.paymentNumber !== paymentNumber) return null
  return toPayment(data)
}

/** 승인 요청의 성공 응답이다. 계약에서 승인 요청은 `READY`를 돌려주지 않으므로 `READY`도 모양이 어긋난 응답이다. */
const parseApprovedPayment = (data: unknown, paymentNumber: string): Payment | null => {
  const payment = parsePayment(data, paymentNumber)
  return payment?.status === 'READY' ? null : payment
}

export type StartFailure =
  | { kind: 'retryable' }
  | { kind: 'unknown' }
  | { kind: 'rejected'; code: Exclude<PaymentErrorCode<'start'>, 'INTERNAL_ERROR'> }

/**
 * 응답을 못 받았거나 `INTERNAL_ERROR`이거나 계약에 없는 `code`면 같은 결제 멱등 키로 다시 보낼 수 있다(`retryable`).
 * 계약에 없는 `code`도 서버에 결제 시도가 생겼을 수 있어 응답을 못 받은 것과 같이 다룬다.
 */
export const classifyStartError = (error: unknown): StartFailure => {
  if (!(error instanceof PaymentError)) return { kind: 'retryable' }
  const { code } = error
  if (!isContractErrorCode('start', code) || code === 'INTERNAL_ERROR') return { kind: 'retryable' }
  return { kind: 'rejected', code }
}

export type PaymentQueryFailure =
  | { kind: 'failed' }
  | { kind: 'other' }
  | { kind: 'rejected'; code: Exclude<PaymentErrorCode<'get'>, 'INTERNAL_ERROR'> }

/**
 * 응답을 못 받은 것과 `INTERNAL_ERROR`는 조회 실패다.
 * 계약에 없는 `code`와 모양이 어긋난 성공 응답은 받은 값을 짐작하지 않도록 그 밖(`other`)이다.
 */
export const classifyPaymentQueryError = (error: unknown): PaymentQueryFailure => {
  if (error instanceof MalformedResponseError) return { kind: 'other' }
  if (!(error instanceof PaymentError)) return { kind: 'failed' }
  const { code } = error
  if (!isContractErrorCode('get', code)) return { kind: 'other' }
  if (code === 'INTERNAL_ERROR') return { kind: 'failed' }
  return { kind: 'rejected', code }
}

const APPROVAL_REJECTION_CODES = ['INVALID_REQUEST', 'PAYMENT_NOT_FOUND', 'ORDER_NOT_PAYABLE', 'PAYMENT_ATTEMPT_CLOSED'] as const

export type ApprovalRejectionCode = (typeof APPROVAL_REJECTION_CODES)[number]

export type ApprovalOutcome =
  | { kind: 'status'; payment: Payment }
  | { kind: 'pgUnavailable' }
  | { kind: 'notProcessed' }
  | { kind: 'unknown' }
  | { kind: 'rejected'; code: ApprovalRejectionCode }

/** 모양이 어긋난 응답은 결과를 모름이다. */
export const classifyApprovalData = (data: unknown, paymentNumber: string): ApprovalOutcome => {
  const payment = parseApprovedPayment(data, paymentNumber)
  return payment ? { kind: 'status', payment } : { kind: 'unknown' }
}

/**
 * 응답을 못 받은 것, `INTERNAL_ERROR`, 계약에 없는 `code`는 결과를 모름이다.
 * 로그인이 이어지지 않은 것은 보내지 않았거나 서버가 `UNAUTHORIZED`로 답해 결제사를 부르지 않은 때이므로 처리되지 않음이다.
 */
export const classifyApprovalError = (error: unknown): ApprovalOutcome => {
  if (error instanceof LoginError) return { kind: 'notProcessed' }
  if (!(error instanceof PaymentError)) return { kind: 'unknown' }
  if (error.code === 'PAYMENT_PG_UNAVAILABLE') return { kind: 'pgUnavailable' }
  const rejection = APPROVAL_REJECTION_CODES.find((code) => code === error.code)
  return rejection ? { kind: 'rejected', code: rejection } : { kind: 'unknown' }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isPaymentStatus = (value: unknown): value is PaymentStatus =>
  (PAYMENT_STATUSES as readonly unknown[]).includes(value)

const toPayment = (data: Record<string, unknown>): Payment | null => {
  const { paymentNumber, status } = data
  if (typeof paymentNumber !== 'string' || paymentNumber === '' || !isPaymentStatus(status)) return null
  switch (status) {
    case 'FAILED':
      return typeof data.failureReason === 'string'
        ? { paymentNumber, status, failureReason: data.failureReason }
        : { paymentNumber, status }
    case 'REJECTED':
      return Number.isSafeInteger(data.refundAmount) && (data.refundAmount as number) >= 0
        ? { paymentNumber, status, refundAmount: data.refundAmount as number }
        : null
    default:
      return { paymentNumber, status }
  }
}
