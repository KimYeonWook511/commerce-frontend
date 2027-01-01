import type { AdminRefund, AdminRefundRetryResult } from '../api/admin/refunds'
import { handleWith, type Answer, type Handler } from './authServer'

export const GET_ADMIN_REFUNDS = { method: 'GET', path: '/admin/refunds' }
export const RETRY_ADMIN_REFUND = { method: 'POST', path: /^\/admin\/refunds\/\d+\/retry$/ }

const PAGE_SIZE = 20

const STATUS_OF_CODE: Record<string, number> = {
  INVALID_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  REFUND_NOT_FOUND: 404,
  INTERNAL_ERROR: 500,
}

/** 거부와 서버 오류다. 표에 없는 `code`는 409다. */
export const adminRefundErrorAnswer = (code: string, data: unknown = null): Answer => ({
  status: STATUS_OF_CODE[code] ?? 409,
  body: { code, message: '요청 실패', data },
})

/** 개수를 주지 않으면 `refunds`가 전부인 목록이다. */
export const adminRefundPageAnswer = (refunds: unknown[], totalCount = refunds.length): Answer => ({
  status: 200,
  body: {
    code: 'SUCCESS',
    message: '성공',
    data: { totalCount, totalPages: Math.ceil(totalCount / PAGE_SIZE), refunds },
  },
})

/** 운영자 환불의 성공 응답이다. `change`로 계약과 다른 응답을 만든다. */
export const adminRefundRetryAnswer = (
  refundId: number,
  result: AdminRefundRetryResult,
  change: Record<string, unknown> = {},
): Answer => {
  const { reviewReason, rejectReason } = result.kind === 'pending' ? result : { reviewReason: null, rejectReason: null }
  const refundStatus = result.kind === 'pending' ? 'PENDING' : 'SUCCEEDED'
  return {
    status: 200,
    body: { code: 'SUCCESS', message: '성공', data: { refundId, refundStatus, reviewReason, rejectReason, ...change } },
  }
}

/** 번호가 클수록 늦게 열린 환불이다. */
export const adminRefundOf = (refundId: number, change: Partial<AdminRefund> = {}): AdminRefund => ({
  refundId,
  orderId: 100 + refundId,
  paymentNumber: `pay-${refundId}`,
  refundedAmount: refundId * 1_000,
  openedAt: new Date(2027, 0, 1, 9, refundId).toISOString(),
  reviewReason: 'NOT_COMPLETED',
  rejectReason: null,
  ...change,
})

/** 열린 순서로 둔 운영자 환불 대상 */
let refunds: AdminRefund[] = []
let completedIds = new Set<number>()
/** 환불마다 다음 운영자 환불이 낼 결과. 없으면 완료다 */
let results = new Map<number, AdminRefundRetryResult>()

/** 바꿀 때까지 `refundId`의 운영자 환불이 이 결과로 끝난다. */
export const setRetryResult = (refundId: number, result: AdminRefundRetryResult) => {
  results.set(refundId, result)
}

/** 완료된 환불은 운영자 환불 대상에서 빠진다. */
export const completeInServer = (refundId: number) => {
  refunds = refunds.filter((refund) => refund.refundId !== refundId)
  completedIds.add(refundId)
}

/** 정한 결과를 목록에 반영하고 답한다. 이미 완료된 환불이면 완료로 답한다. */
export const retryAnswerInServer: Handler = async ({ url }) => {
  const refundId = Number(/\/(\d+)\/retry$/.exec(url)?.[1])
  if (completedIds.has(refundId)) return adminRefundRetryAnswer(refundId, { kind: 'completed' })
  if (!refunds.some((refund) => refund.refundId === refundId)) return adminRefundErrorAnswer('REFUND_NOT_FOUND')

  const result = results.get(refundId) ?? { kind: 'completed' }
  if (result.kind === 'completed') {
    completeInServer(refundId)
  } else {
    const { reviewReason, rejectReason } = result
    refunds = refunds.map((refund) => (refund.refundId === refundId ? { ...refund, reviewReason, rejectReason } : refund))
  }
  return adminRefundRetryAnswer(refundId, result)
}

/** 열린 순서로 20건씩 답한다. */
export const refundsAnswerInServer: Handler = async ({ url }) => {
  const page = new URL(url, 'http://localhost').searchParams.get('page') ?? '1'
  if (!/^[1-9]\d*$/.test(page)) return adminRefundErrorAnswer('INVALID_REQUEST', { page: '틀린 값' })
  const end = Number(page) * PAGE_SIZE
  return adminRefundPageAnswer(refunds.slice(end - PAGE_SIZE, end), refunds.length)
}

/** `initial`만 운영자 환불 대상인 서버로 답한다. 순서는 상관없다. */
export const runAdminRefundServer = (...initial: AdminRefund[]) => {
  refunds = initial.toSorted((a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt))
  completedIds = new Set()
  results = new Map()
  handleWith(GET_ADMIN_REFUNDS, refundsAnswerInServer)
  handleWith(RETRY_ADMIN_REFUND, retryAnswerInServer)
}
