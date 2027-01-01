import type {
  AdminStockChange,
  AdminStockRejectionReasons,
  StockChangeDirection,
  StockReason,
} from '../../api/admin/stocks'

export const STOCK_REASON_LABELS: Record<StockReason, string> = {
  INBOUND: '입고',
  DISPOSAL: '폐기',
  ADJUSTMENT: '조정',
  ORDER_CREATED: '주문 생성',
  ORDER_EXPIRED: '주문 만료',
  ORDER_ABANDONED: '기존 주문 포기',
  ORDER_CANCELED: '주문 취소',
}

export const DIRECTION_LABELS: Record<StockChangeDirection, string> = { increase: '늘리기', decrease: '줄이기' }

export const CONFIRM_TITLES: Record<StockChangeDirection, string> = {
  increase: '재고를 늘릴까요?',
  decrease: '재고를 줄일까요?',
}

const REASON_PHRASES: Record<AdminStockChange['reason'], string> = {
  INBOUND: '입고로',
  DISPOSAL: '폐기로',
  ADJUSTMENT: '조정으로',
}

/** 변경을 가리키는 말이다. 예: "폐기로 4개 줄이기(메모: 박스 파손)" */
export const describeChange = ({ direction, reason, quantity, memo }: AdminStockChange) =>
  `${REASON_PHRASES[reason]} ${quantity.toLocaleString()}개 ${DIRECTION_LABELS[direction]}` +
  (memo ? `(메모: ${memo})` : '')

export const succeededMessageOf = ({ direction, quantity }: AdminStockChange) =>
  `재고를 ${quantity.toLocaleString()}개 ${direction === 'increase' ? '늘렸습니다' : '줄였습니다'}.`

export const failedMessageOf = ({ direction }: AdminStockChange) =>
  `재고를 ${direction === 'increase' ? '늘리지' : '줄이지'} 못했습니다.`

export const REFUSED_MESSAGES = {
  notEnough: '재고가 모자라 줄이지 못했습니다.',
  limitExceeded: '재고 상한을 넘어 늘리지 못했습니다.',
  keyConflict: '이 요청으로는 재고가 바뀌지 않았습니다.',
}

export const unknownMessageOf = (change: AdminStockChange) =>
  `${describeChange(change)}가 반영됐는지 확인하지 못했습니다.`

export const UNKNOWN_GUIDE =
  '재고 수량과 이력에서 확인해 주세요. 이 화면에서 같은 내용으로 다시 누르면 한 번만 반영됩니다.'

/** 결과를 모르는 변경과 같은 내용을 다시 보낸 것이 거부됐을 때 그 이유 뒤에 붙인다. */
export const EARLIER_UNKNOWN_MESSAGE = '앞서 보낸 같은 변경이 반영됐는지는 확인하지 못했습니다.'

/** 변경마다의 안내를 놓을 자리가 없을 때 보인다. 로그인 화면에서는 누가 보는지 몰라 상품과 수량을 적지 않는다. */
export const LEFT_UNKNOWN_MESSAGE = '앞서 보낸 재고 변경이 반영됐는지 확인하지 못했습니다.'

export const QUANTITY_LABEL = '변경 수량'

/** 칸 아래에 보이지 못하는 거부의 문구다. 운영자가 칸에서 고칠 수 있는 이유가 없으면 요청이 잘못됐다고만 알린다. */
export const rejectedMessageOf = ({ quantity, memo }: AdminStockRejectionReasons) => {
  const reasons = [quantity && `${QUANTITY_LABEL}: ${quantity}`, memo && `메모: ${memo}`].filter(Boolean)
  return reasons.length > 0
    ? `재고를 바꾸지 못했습니다. ${reasons.join(', ')}`
    : '요청이 잘못돼 재고를 바꾸지 못했습니다.'
}
