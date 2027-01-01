import type { AdminRefund } from '../api/admin/refunds'
import { handleWith, type Answer, type Handler } from './authServer'

export const GET_ADMIN_REFUNDS = { method: 'GET', path: '/admin/refunds' }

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
  handleWith(GET_ADMIN_REFUNDS, refundsAnswerInServer)
}
