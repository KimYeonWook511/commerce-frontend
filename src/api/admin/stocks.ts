import { LoginError, type RequestAsMemberOptions } from '../client'
import { MalformedResponseError } from '../errors'
import { requestData } from '../memberRequest'

const OPERATOR_REASONS = ['INBOUND', 'DISPOSAL', 'ADJUSTMENT'] as const
const ORDER_REASONS = ['ORDER_CREATED', 'ORDER_EXPIRED', 'ORDER_ABANDONED', 'ORDER_CANCELED'] as const

/** 입고, 폐기, 조정과 주문 생성, 주문 만료, 기존 주문 포기, 주문 취소다. */
export type StockReason = (typeof OPERATOR_REASONS)[number] | (typeof ORDER_REASONS)[number]

export interface AdminStock {
  productId: number
  stockQuantity: number
  /** 품절로 보이는지 */
  soldOut: boolean
}

export interface StockOperator {
  memberId: number
  username: string
}

export interface AdminStockHistory {
  /** 시간대가 붙은 시각 */
  changedAt: string
  /** 늘면 양수, 줄면 음수 */
  changeQuantity: number
  /** 바뀐 뒤 재고 수량 */
  stockQuantity: number
  reason: StockReason
  memo: string | null
  /** 바꾼 운영자. 운영자 사유면 반드시 있다 */
  operator: StockOperator | null
  /** 주문 번호. 주문 사유면 반드시 있다 */
  orderId: number | null
}

export interface AdminStockHistoryPage {
  /** 전체 이력 수 */
  totalCount: number
  /** 페이지 수 */
  totalPages: number
  /** 최신순 */
  histories: AdminStockHistory[]
}

interface StockChangeContent {
  /** 변경 수량. 줄이기도 양수다 */
  quantity: number
  memo?: string
}

export type AdminStockChange =
  | ({ direction: 'increase'; reason: 'INBOUND' | 'ADJUSTMENT' } & StockChangeContent)
  | ({ direction: 'decrease'; reason: 'DISPOSAL' | 'ADJUSTMENT' } & StockChangeContent)

export type StockChangeDirection = AdminStockChange['direction']

export interface AdminStockChangeResult {
  /** 그 변경 바로 뒤의 재고 수량. 다시 보낸 요청이면 지금 재고 수량과 다를 수 있다 */
  stockQuantity: number
}

const REASON_FIELDS = ['quantity', 'memo'] as const

/** 칸마다 서버가 거부한 이유다. */
export type AdminStockRejectionReasons = Partial<Record<(typeof REASON_FIELDS)[number], string>>

/**
 * 서버가 `code`를 실어 거절한 응답이다. 응답을 못 받은 것은 이 오류가 아니다.
 * 이 오류는 console에 남으므로 받은 값을 메시지에 넣지 않고, 펼쳐도 보이지 않게 private 필드에 둔다.
 */
export class AdminStockError extends Error {
  readonly #code: string
  readonly #data: unknown

  constructor(code: string, data?: unknown) {
    super('관리자 재고 요청이 거절됐습니다')
    this.name = 'AdminStockError'
    this.#code = code
    this.#data = code === 'INVALID_REQUEST' ? data : undefined
  }

  get code(): string {
    return this.#code
  }

  /** `INVALID_REQUEST`에 실려 온, 검사하지 않은 값이다. 다른 `code`면 `undefined`다. */
  get data(): unknown {
    return this.#data
  }
}

type SendOptions = Pick<RequestAsMemberOptions, 'isWanted'>

const toAdminStockError = (code: string, data: unknown) => new AdminStockError(code, data)

export const getAdminStock = async (memberId: number, productId: number): Promise<AdminStock> => {
  const data = await requestData(
    memberId,
    { url: `/admin/products/${productId}/stock` },
    { successStatus: 200, toError: toAdminStockError, resend: true },
  )
  const stock = parseStock(data, productId)
  if (!stock) throw new MalformedResponseError()
  return stock
}

export const getAdminStockHistories = async (
  memberId: number,
  productId: number,
  page: number,
): Promise<AdminStockHistoryPage> => {
  const data = await requestData(
    memberId,
    { url: `/admin/products/${productId}/stock/histories`, params: { page } },
    { successStatus: 200, toError: toAdminStockError, resend: true },
  )
  const histories = parseHistoryPage(data)
  if (!histories) throw new MalformedResponseError()
  return histories
}

/** 결과를 모르는 앞 변경과 같은 내용이면 그 재고 멱등 키를 준다. 새 키로 보내면 재고가 한 번 더 바뀐다. */
export const changeAdminStock = async (
  memberId: number,
  productId: number,
  { direction, reason, quantity, memo }: AdminStockChange,
  idempotencyKey: string,
  { isWanted }: SendOptions = {},
): Promise<AdminStockChangeResult> => {
  const data = await requestData(
    memberId,
    {
      method: 'post',
      url: `/admin/products/${productId}/stock/${direction}`,
      data: { reason, quantity, ...(memo !== undefined && { memo }) },
      headers: { 'Idempotency-Key': idempotencyKey },
    },
    { successStatus: 200, toError: toAdminStockError, resend: true, isWanted },
  )
  if (!isRecord(data) || !isNonNegativeInteger(data.stockQuantity)) throw new MalformedResponseError()
  return { stockQuantity: data.stockQuantity }
}

/**
 * - `failed`: 응답을 받지 못했거나, 서버가 처리하지 못했거나, 로그인이 이어지지 않았다.
 * - `other`: 계약에 없는 응답이다.
 */
export type AdminStockQueryFailure =
  | { kind: 'failed' }
  | { kind: 'notFound' }
  | { kind: 'forbidden' }
  | { kind: 'other' }

export const classifyAdminStockQueryError = (error: unknown): AdminStockQueryFailure => {
  if (error instanceof MalformedResponseError) return { kind: 'other' }
  if (!(error instanceof AdminStockError) || error.code === 'INTERNAL_ERROR') return { kind: 'failed' }
  if (error.code === 'PRODUCT_NOT_FOUND') return { kind: 'notFound' }
  if (error.code === 'FORBIDDEN') return { kind: 'forbidden' }
  return { kind: 'other' }
}

/**
 * - `rejected`: 보낸 값이 거부됐다. `reasons`에는 변경 수량과 메모 가운데 이유를 읽을 수 있는 것만 있다.
 * - `notEnough`: 재고가 모자라 줄이지 못했다.
 * - `limitExceeded`: 재고 상한을 넘어 늘리지 못했다.
 * - `keyConflict`: 재고 멱등 키가 다른 변경에 쓰였다.
 * - `loginEnded`: 로그인이 끝나 바꾸지 못했다.
 * - `unknown`: 서버가 처리했는지 알 수 없다. `outsideContract`는 그 요청의 계약에 없는 응답을 받았는지다.
 */
export type AdminStockChangeFailure =
  | { kind: 'rejected'; reasons: AdminStockRejectionReasons }
  | { kind: 'notEnough' }
  | { kind: 'limitExceeded' }
  | { kind: 'keyConflict' }
  | { kind: 'notFound' }
  | { kind: 'forbidden' }
  | { kind: 'loginEnded' }
  | { kind: 'unknown'; outsideContract: boolean }

export const classifyAdminStockChangeError = (
  direction: StockChangeDirection,
  error: unknown,
): AdminStockChangeFailure => {
  if (error instanceof LoginError && error.reason === 'ended') return { kind: 'loginEnded' }
  if (error instanceof MalformedResponseError) return { kind: 'unknown', outsideContract: true }
  if (!(error instanceof AdminStockError) || error.code === 'INTERNAL_ERROR') {
    return { kind: 'unknown', outsideContract: false }
  }
  if (error.code === 'INVALID_REQUEST') return { kind: 'rejected', reasons: toRejectionReasons(error.data) }
  if (error.code === 'STOCK_NOT_ENOUGH' && direction === 'decrease') return { kind: 'notEnough' }
  if (error.code === 'STOCK_LIMIT_EXCEEDED' && direction === 'increase') return { kind: 'limitExceeded' }
  if (error.code === 'STOCK_IDEMPOTENCY_KEY_CONFLICT') return { kind: 'keyConflict' }
  if (error.code === 'PRODUCT_NOT_FOUND') return { kind: 'notFound' }
  if (error.code === 'FORBIDDEN') return { kind: 'forbidden' }
  return { kind: 'unknown', outsideContract: true }
}

function toRejectionReasons(data: unknown): AdminStockRejectionReasons {
  const reasons: AdminStockRejectionReasons = {}
  if (!isRecord(data)) return reasons
  for (const field of REASON_FIELDS) {
    const reason = data[field]
    if (typeof reason === 'string') reasons[field] = reason
  }
  return reasons
}

function parseStock(data: unknown, productId: number): AdminStock | null {
  if (!isRecord(data) || data.productId !== productId) return null
  const { stockQuantity, soldOut } = data
  if (!isNonNegativeInteger(stockQuantity) || typeof soldOut !== 'boolean') return null
  return { productId, stockQuantity, soldOut }
}

function parseHistoryPage(data: unknown): AdminStockHistoryPage | null {
  if (!isRecord(data) || !Array.isArray(data.histories)) return null
  const { totalCount, totalPages } = data
  if (!isNonNegativeInteger(totalCount) || !isNonNegativeInteger(totalPages)) return null
  const histories: AdminStockHistory[] = []
  for (const value of data.histories) {
    const history = parseHistory(value)
    if (!history) return null
    histories.push(history)
  }
  return { totalCount, totalPages, histories }
}

function parseHistory(data: unknown): AdminStockHistory | null {
  if (!isRecord(data)) return null
  const { changedAt, changeQuantity, stockQuantity, memo, orderId } = data
  if (typeof changedAt !== 'string' || Number.isNaN(Date.parse(changedAt))) return null
  if (!isInteger(changeQuantity) || changeQuantity === 0 || !isNonNegativeInteger(stockQuantity)) return null
  if (memo !== null && typeof memo !== 'string') return null
  if (orderId !== null && !isPositiveInteger(orderId)) return null
  const operator = parseOperator(data.operator)
  if (operator === undefined) return null

  const operatorReason = OPERATOR_REASONS.find((value) => value === data.reason)
  const orderReason = ORDER_REASONS.find((value) => value === data.reason)
  const reason = operatorReason ?? orderReason
  if (!reason || (operatorReason && operator === null) || (orderReason && orderId === null)) return null
  return { changedAt, changeQuantity, stockQuantity, reason, memo, operator, orderId }
}

/** 운영자가 없다는 `null`은 그대로 두고, 모양이 어긋나면 `undefined`다. */
function parseOperator(data: unknown): StockOperator | null | undefined {
  if (data === null) return null
  if (!isRecord(data) || !isPositiveInteger(data.memberId) || typeof data.username !== 'string') return undefined
  return { memberId: data.memberId, username: data.username }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isInteger = (value: unknown): value is number => Number.isSafeInteger(value)

const isPositiveInteger = (value: unknown): value is number => isInteger(value) && value > 0

const isNonNegativeInteger = (value: unknown): value is number => isInteger(value) && value >= 0
