import { LoginError, type RequestAsMemberOptions } from '../client'
import { MalformedResponseError } from '../errors'
import { requestData } from '../memberRequest'

/** 서버가 결제사에 확인하고 취소를 보낸 뒤 답하므로 다른 요청보다 오래 기다린다. */
const RETRY_TIMEOUT_MS = 30_000

const REVIEW_REASONS = ['NOT_COMPLETED', 'PG_REJECTED'] as const

/** 운영자 환불 대상인 이유다. 결제사의 거절 없이 완료되지 않음과 결제사가 거절함이다. */
export type RefundReviewReason = (typeof REVIEW_REASONS)[number]

interface RefundReview {
  reviewReason: RefundReviewReason
  /** 결제사가 알려 준 거절 이유. 없으면 `null`이다 */
  rejectReason: string | null
}

export interface AdminRefund extends RefundReview {
  refundId: number
  orderId: number
  paymentNumber: string
  /** 환불 금액(원) */
  refundedAmount: number
  /** 환불이 열린 때 */
  openedAt: string
}

export interface AdminRefundPage {
  /** 전체 환불 수 */
  totalCount: number
  /** 페이지 수 */
  totalPages: number
  /** 환불이 열린 순서 */
  refunds: AdminRefund[]
}

/** 완료되지 않은 환불도 성공 응답으로 온다. */
export type AdminRefundRetryResult = { kind: 'completed' } | ({ kind: 'pending' } & RefundReview)

/**
 * 서버가 `code`를 실어 거절한 응답이다. 응답을 못 받은 것은 이 오류가 아니다.
 * 이 오류는 console에 남으므로 받은 값을 메시지에 넣지 않고, 펼쳐도 보이지 않게 private 필드에 둔다.
 */
export class AdminRefundError extends Error {
  readonly #code: string

  constructor(code: string) {
    super('관리자 환불 요청이 거절됐습니다')
    this.name = 'AdminRefundError'
    this.#code = code
  }

  get code(): string {
    return this.#code
  }
}

const toAdminRefundError = (code: string) => new AdminRefundError(code)

/** `page`는 주소에 적힌 글자 그대로다. */
export const getAdminRefunds = async (memberId: number, page: string | undefined): Promise<AdminRefundPage> => {
  const data = await requestData(
    memberId,
    { url: '/admin/refunds', params: { page } },
    { successStatus: 200, toError: toAdminRefundError, resend: true },
  )
  const refunds = parseRefundPage(data)
  if (!refunds) throw new MalformedResponseError()
  return refunds
}

export const retryAdminRefund = async (
  memberId: number,
  refundId: number,
  { isWanted }: Pick<RequestAsMemberOptions, 'isWanted'> = {},
): Promise<AdminRefundRetryResult> => {
  const data = await requestData(
    memberId,
    { method: 'post', url: `/admin/refunds/${refundId}/retry` },
    { successStatus: 200, toError: toAdminRefundError, resend: true, isWanted, timeoutMs: RETRY_TIMEOUT_MS },
  )
  const result = parseRetryResult(data, refundId)
  if (!result) throw new MalformedResponseError()
  return result
}

/**
 * - `failed`: 응답을 받지 못했거나, 서버가 처리하지 못했거나, 로그인이 이어지지 않았다.
 * - `invalid`: 페이지 번호가 거부됐다.
 * - `other`: 목록 조회의 계약에 없는 응답이다.
 */
export type AdminRefundQueryFailure =
  | { kind: 'failed' }
  | { kind: 'invalid' }
  | { kind: 'forbidden' }
  | { kind: 'other' }

export const classifyAdminRefundQueryError = (error: unknown): AdminRefundQueryFailure => {
  if (error instanceof MalformedResponseError) return { kind: 'other' }
  if (!(error instanceof AdminRefundError) || error.code === 'INTERNAL_ERROR') return { kind: 'failed' }
  if (error.code === 'INVALID_REQUEST') return { kind: 'invalid' }
  if (error.code === 'FORBIDDEN') return { kind: 'forbidden' }
  return { kind: 'other' }
}

const NOT_RETRYABLE_CODES = ['REFUND_NOT_FOUND', 'REFUND_NOT_RETRYABLE', 'INVALID_REQUEST']

/**
 * - `notRetryable`: 운영자 환불할 수 없는 환불이다.
 * - `loginEnded`: 로그인이 끝나 환불을 요청하지 못했다.
 * - `unknown`: 환불이 완료됐는지 알 수 없다. `outsideContract`는 운영자 환불의 계약에 없는 응답을 받았는지다.
 */
export type AdminRefundRetryFailure =
  | { kind: 'notRetryable' }
  | { kind: 'forbidden' }
  | { kind: 'loginEnded' }
  | { kind: 'unknown'; outsideContract: boolean }

export const classifyAdminRefundRetryError = (error: unknown): AdminRefundRetryFailure => {
  if (error instanceof LoginError && error.reason === 'ended') return { kind: 'loginEnded' }
  if (error instanceof MalformedResponseError) return { kind: 'unknown', outsideContract: true }
  if (!(error instanceof AdminRefundError) || error.code === 'INTERNAL_ERROR') {
    return { kind: 'unknown', outsideContract: false }
  }
  if (NOT_RETRYABLE_CODES.includes(error.code)) return { kind: 'notRetryable' }
  if (error.code === 'FORBIDDEN') return { kind: 'forbidden' }
  return { kind: 'unknown', outsideContract: true }
}

function parseRefundPage(data: unknown): AdminRefundPage | null {
  if (!isRecord(data) || !Array.isArray(data.refunds)) return null
  const { totalCount, totalPages } = data
  if (!isNonNegativeInteger(totalCount) || !isNonNegativeInteger(totalPages)) return null
  const refunds: AdminRefund[] = []
  for (const value of data.refunds) {
    const refund = parseRefund(value)
    if (!refund) return null
    refunds.push(refund)
  }
  return { totalCount, totalPages, refunds }
}

function parseRefund(data: unknown): AdminRefund | null {
  if (!isRecord(data)) return null
  const { refundId, orderId, paymentNumber, refundedAmount, openedAt } = data
  if (!isPositiveInteger(refundId) || !isPositiveInteger(orderId) || !isPositiveInteger(refundedAmount)) return null
  if (typeof paymentNumber !== 'string' || paymentNumber === '') return null
  if (typeof openedAt !== 'string' || Number.isNaN(Date.parse(openedAt))) return null
  const review = parseReview(data)
  return review && { refundId, orderId, paymentNumber, refundedAmount, openedAt, ...review }
}

function parseRetryResult(data: unknown, refundId: number): AdminRefundRetryResult | null {
  if (!isRecord(data) || data.refundId !== refundId) return null
  if (data.refundStatus === 'SUCCEEDED') return { kind: 'completed' }
  if (data.refundStatus !== 'PENDING') return null
  const review = parseReview(data)
  return review && { kind: 'pending', ...review }
}

function parseReview(data: Record<string, unknown>): RefundReview | null {
  const { rejectReason } = data
  const reviewReason = REVIEW_REASONS.find((value) => value === data.reviewReason)
  if (!reviewReason || (rejectReason !== null && typeof rejectReason !== 'string')) return null
  return { reviewReason, rejectReason }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0

const isNonNegativeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
