import type { AdminStockHistory, StockChangeDirection, StockReason } from '../api/admin/stocks'
import { adminProductErrorAnswer, setStockQuantity, stockInServer } from './adminProducts'
import { answerWith, handleWith, type Answer, type Handler, type Path } from './authServer'
import { signedInEmail } from './member'

export const GET_ADMIN_STOCK = { method: 'GET', path: /^\/admin\/products\/\d+\/stock$/ }
export const GET_ADMIN_STOCK_HISTORIES = { method: 'GET', path: /^\/admin\/products\/\d+\/stock\/histories$/ }
export const INCREASE_ADMIN_STOCK = { method: 'POST', path: /^\/admin\/products\/\d+\/stock\/increase$/ }
export const DECREASE_ADMIN_STOCK = { method: 'POST', path: /^\/admin\/products\/\d+\/stock\/decrease$/ }

const PAGE_SIZE = 20
const STOCK_LIMIT = 1_000_000
const REASONS: Record<StockChangeDirection, unknown[]> = {
  increase: ['INBOUND', 'ADJUSTMENT'],
  decrease: ['DISPOSAL', 'ADJUSTMENT'],
}
const OPERATOR = { memberId: 1, username: '김운영' }

/** 재고 요청의 성공 응답이다. */
export const adminStockAnswer = (data: unknown): Answer => ({
  status: 200,
  body: { code: 'SUCCESS', message: '성공', data },
})

/** 상품마다 일어난 순서로 둔 재고 변경 이력 */
let histories = new Map<number, AdminStockHistory[]>()
/** 받아들인 변경의 내용과 처음 응답. 운영자와 재고 멱등 키로 찾는다 */
let accepted = new Map<string, { content: string; answer: Answer }>()

const productIdOf = (url: string) => Number(/\/products\/(\d+)\//.exec(url)?.[1])

export const stockAnswerInServer: Handler = async ({ url }) => {
  const stock = stockInServer(productIdOf(url))
  return stock ? adminStockAnswer(stock) : adminProductErrorAnswer('PRODUCT_NOT_FOUND')
}

/** 최신순으로 20줄씩 답한다. */
export const historiesAnswerInServer: Handler = async ({ url }) => {
  const productId = productIdOf(url)
  if (!stockInServer(productId)) return adminProductErrorAnswer('PRODUCT_NOT_FOUND')
  const page = Number(new URL(url, 'http://localhost').searchParams.get('page') ?? 1)
  if (!Number.isInteger(page) || page < 1) return adminProductErrorAnswer('INVALID_REQUEST', { page: '1부터입니다' })
  const all = (histories.get(productId) ?? []).toReversed()
  return adminStockAnswer({
    totalCount: all.length,
    totalPages: Math.ceil(all.length / PAGE_SIZE),
    histories: all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
  })
}

/** 재고를 `changeQuantity`만큼 바꾸고 이력 한 줄을 남긴다. 주문 사유면 `orderId`를 준다. */
export const changeStockInServer = (
  productId: number,
  reason: StockReason,
  changeQuantity: number,
  { orderId = null, memo = null }: Partial<Pick<AdminStockHistory, 'orderId' | 'memo'>> = {},
) => {
  const stock = stockInServer(productId)
  if (!stock) throw new Error(`없는 상품의 재고를 바꿨습니다: ${productId}`)
  const stockQuantity = stock.stockQuantity + changeQuantity
  setStockQuantity(productId, stockQuantity)
  const line: AdminStockHistory = {
    changedAt: new Date().toISOString(),
    changeQuantity,
    stockQuantity,
    reason,
    memo,
    operator: orderId === null ? OPERATOR : null,
    orderId,
  }
  histories.set(productId, [...(histories.get(productId) ?? []), line])
}

/** 입력 제약을 어긴 값마다 이유를 준다. */
const rejectionsOf = (direction: StockChangeDirection, key: unknown, body: Record<string, unknown>, memo: string) => ({
  ...((typeof key !== 'string' || key.length < 1 || key.length > 64) && { 'Idempotency-Key': '1자부터 64자까지입니다' }),
  ...(!REASONS[direction].includes(body.reason) && { reason: '쓸 수 없는 사유입니다' }),
  ...((!Number.isInteger(body.quantity) || Number(body.quantity) < 1 || Number(body.quantity) > 10_000) && {
    quantity: '1부터 10,000까지의 정수입니다',
  }),
  ...([...memo].length > 100 && { memo: '100자까지입니다' }),
})

/** 늘리기·줄이기를 계약의 판정 순서대로 반영한다. 받아들인 재고 멱등 키로 같은 내용이 다시 오면 처음과 같이 답한다. */
export const changeAnswerInServer: Handler = async ({ url, body, headers }) => {
  const productId = productIdOf(url)
  const direction = url.endsWith('/increase') ? 'increase' : 'decrease'
  const sent = body as { reason: StockReason; quantity: number; memo?: string }
  const key = headers['idempotency-key']
  const memo = (sent.memo ?? '').replace(/^ +| +$/g, '')
  const rejections = rejectionsOf(direction, key, { ...sent }, memo)
  if (Object.keys(rejections).length > 0) return adminProductErrorAnswer('INVALID_REQUEST', rejections)

  const acceptedKey = JSON.stringify([signedInEmail(), key])
  const content = JSON.stringify([productId, direction, sent.reason, sent.quantity, memo])
  const earlier = accepted.get(acceptedKey)
  if (earlier) {
    return earlier.content === content ? earlier.answer : adminProductErrorAnswer('STOCK_IDEMPOTENCY_KEY_CONFLICT')
  }

  const stock = stockInServer(productId)
  if (!stock) return adminProductErrorAnswer('PRODUCT_NOT_FOUND')
  const changeQuantity = direction === 'increase' ? sent.quantity : -sent.quantity
  const stockQuantity = stock.stockQuantity + changeQuantity
  if (stockQuantity < 0) return adminProductErrorAnswer('STOCK_NOT_ENOUGH')
  if (direction === 'increase' && stockQuantity > STOCK_LIMIT) return adminProductErrorAnswer('STOCK_LIMIT_EXCEEDED')

  changeStockInServer(productId, sent.reason, changeQuantity, { memo: memo || null })
  const answer = adminStockAnswer({ stockQuantity })
  accepted.set(acceptedKey, { content, answer })
  return answer
}

/** 늘리기·줄이기의 결과를 알려 주지 않고 `answer`로 답한다. `isApplied`면 재고는 바꾼다. */
export const hideChangeResult =
  (answer: Answer, { isApplied }: { isApplied: boolean }): Handler =>
  async (request) => {
    if (isApplied) await changeAnswerInServer(request)
    return answer
  }

/** 이력이 없는 서버로 재고의 요청 넷에 답한다. 상품, 판매 상태, 재고 수량은 `runAdminProductServer`의 것을 쓴다. */
export const runAdminStockServer = () => {
  histories = new Map()
  accepted = new Map()
  handleWith(GET_ADMIN_STOCK, stockAnswerInServer)
  handleWith(GET_ADMIN_STOCK_HISTORIES, historiesAnswerInServer)
  handleWith(INCREASE_ADMIN_STOCK, changeAnswerInServer)
  handleWith(DECREASE_ADMIN_STOCK, changeAnswerInServer)
}

/**
 * 다음에 `target`으로 오는 요청의 답을, 돌려준 함수를 부를 때까지 늦춘다.
 * `handledAt`이 `request`면 요청이 온 때의 값을 읽거나 바꾸고, `answer`면 답할 때 한다.
 */
export const delayAnswer = (target: Path, handler: Handler, handledAt: 'request' | 'answer' = 'request') => {
  let release!: () => void
  const released = new Promise<void>((resolve) => (release = resolve))
  answerWith(target, async (request) => {
    const answer = handledAt === 'request' && (await handler(request))
    await released
    return answer || handler(request)
  })
  return release
}
