import type { AdminStockHistory, StockReason } from '../api/admin/stocks'
import { adminProductErrorAnswer, setStockQuantity, stockInServer } from './adminProducts'
import { answerWith, handleWith, type Answer, type Handler, type Path } from './authServer'

export const GET_ADMIN_STOCK = { method: 'GET', path: /^\/admin\/products\/\d+\/stock$/ }
export const GET_ADMIN_STOCK_HISTORIES = { method: 'GET', path: /^\/admin\/products\/\d+\/stock\/histories$/ }

const PAGE_SIZE = 20
const OPERATOR = { memberId: 1, username: '김운영' }

/** 두 조회의 성공 응답이다. */
export const adminStockAnswer = (data: unknown): Answer => ({
  status: 200,
  body: { code: 'SUCCESS', message: '성공', data },
})

/** 상품마다 일어난 순서로 둔 재고 변경 이력 */
let histories = new Map<number, AdminStockHistory[]>()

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

/** 이력이 없는 서버로 재고와 이력의 조회에 답한다. 상품, 판매 상태, 재고 수량은 `runAdminProductServer`의 것을 쓴다. */
export const runAdminStockServer = () => {
  histories = new Map()
  handleWith(GET_ADMIN_STOCK, stockAnswerInServer)
  handleWith(GET_ADMIN_STOCK_HISTORIES, historiesAnswerInServer)
}

/** 다음에 `target`으로 오는 요청에, 요청이 온 때의 값을 실은 답을 돌려준 함수를 부를 때까지 늦춘다. */
export const delayAnswer = (target: Path, handler: Handler) => {
  let release!: () => void
  const released = new Promise<void>((resolve) => (release = resolve))
  answerWith(target, async (request) => {
    const answer = await handler(request)
    await released
    return answer
  })
  return release
}
