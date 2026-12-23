/** 구매자가 스스로 그만둔 코드다. 알리지 않는다. */
const CANCELED_CODES: readonly string[] = ['PAY_PROCESS_CANCELED', 'USER_CANCEL']

/** 결제사의 실패 코드를 구매자에게 보일 안내로 바꾼다. 알릴 것이 없으면 `null`이다. */
export function authFailureMessage(code: string | null): string | null {
  if (code === null || CANCELED_CODES.includes(code)) return null
  if (code === 'REJECT_CARD_COMPANY') {
    return '카드사가 결제를 거절했습니다. 다른 카드나 결제수단으로 다시 결제해 주세요.'
  }
  return '결제하지 못했습니다. 다시 결제해 주세요.'
}
