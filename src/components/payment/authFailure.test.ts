import { describe, expect, it } from 'vitest'
import { authFailureMessage } from './authFailure'

describe('실패 코드의 안내', () => {
  it.each([null, 'PAY_PROCESS_CANCELED', 'USER_CANCEL'])('%s이면 알리지 않는다', (code) => {
    expect(authFailureMessage(code)).toBeNull()
  })

  it('카드사가 거절했으면 다른 결제수단을 권한다', () => {
    expect(authFailureMessage('REJECT_CARD_COMPANY')).toBe(
      '카드사가 결제를 거절했습니다. 다른 카드나 결제수단으로 다시 결제해 주세요.',
    )
  })

  it.each(['PAY_PROCESS_ABORTED', 'UNKNOWN', '모르는 코드'])(
    '그 밖의 코드(%s)는 정해진 안내만 보이고 코드를 드러내지 않는다',
    (code) => {
      expect(authFailureMessage(code)).toBe('결제하지 못했습니다. 다시 결제해 주세요.')
    },
  )
})
