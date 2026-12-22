import { useState } from 'react'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type OrderCancelResult } from '../../api/orders'
import { type CancelOrderOutcome, type CancelRejectedCode } from '../../hooks/useOrders'
import { renderWithProviders } from '../../test/render'
import CancelOrderControl from './CancelOrderControl'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

const ORDER_ID = 7

const ROUTES = [
  { path: '/orders', element: <p>주문 내역 화면</p> },
  { path: '/', element: <p>상품 목록 화면</p> },
]

type Cancel = (orderId: number) => Promise<CancelOrderOutcome>

const showResult = vi.fn<(result: OrderCancelResult) => void>()
const trackCancel = vi.fn(() => showResult)

function renderControl(cancel: Cancel, isSending = false) {
  return renderWithProviders(
    <CancelOrderControl orderId={ORDER_ID} cancel={cancel} trackCancel={trackCancel} isSending={isSending} />,
    {
      route: `/orders/${ORDER_ID}`,
      path: '/orders/:orderId',
      routes: ROUTES,
    },
  )
}

const button = (name: string) => screen.queryByRole('button', { name })
const confirmGroup = () => screen.queryByRole('group', { name: '주문 취소 확인' })

const click = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element)
  })

/** 결과를 테스트가 정할 때까지 붙잡아 두는 취소다. */
function heldCancel() {
  let settle!: (outcome: CancelOrderOutcome) => void
  const cancel = vi.fn<Cancel>(
    () =>
      new Promise((resolve) => {
        settle = resolve
      }),
  )
  return {
    cancel,
    settle: (outcome: CancelOrderOutcome) =>
      act(async () => {
        settle(outcome)
      }),
  }
}

/** 페이지의 hook처럼 `cancel`이 끝날 때까지 보내는 중이라고 내려준다. */
function SendingPage({ cancel }: { cancel: Cancel }) {
  const [isSending, setSending] = useState(false)
  const send = async (orderId: number) => {
    setSending(true)
    try {
      return await cancel(orderId)
    } finally {
      setSending(false)
    }
  }
  return <CancelOrderControl orderId={ORDER_ID} cancel={send} trackCancel={trackCancel} isSending={isSending} />
}

const resolved = (outcome: CancelOrderOutcome) => vi.fn<Cancel>().mockResolvedValue(outcome)

const succeeded = (refundStatus: 'PENDING' | 'SUCCEEDED', bySignedInMember = true): CancelOrderOutcome => ({
  kind: 'succeeded',
  result: { orderId: ORDER_ID, status: 'CANCELED', refundStatus, refundedAmount: 58000, remainingAmount: 0 },
  bySignedInMember,
})
const rejected = (code: CancelRejectedCode): CancelOrderOutcome => ({ kind: 'rejected', code, bySignedInMember: true })
const UNKNOWN: CancelOrderOutcome = { kind: 'unknown', bySignedInMember: true }

async function openAndConfirm() {
  await click(button('주문 취소') as HTMLElement)
  await click(button('취소하기') as HTMLElement)
}

/** 마지막으로 띄운 toast에 단 버튼이다. */
const actionOf = (show: typeof toast.error) => {
  const options = vi.mocked(show).mock.lastCall?.[1]
  return options?.action as { label: string; onClick: (event: unknown) => void } | undefined
}

beforeEach(() => {
  showResult.mockClear()
  trackCancel.mockClear()
  vi.mocked(toast.success).mockReset()
  vi.mocked(toast.error).mockReset()
  vi.mocked(toast.warning).mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('확인', () => {
  it('주문 취소를 누르면 남은 상품이 모두 취소된다는 확인과 취소하기·돌아가기가 열린다', async () => {
    const cancel = vi.fn<Cancel>()
    renderControl(cancel)

    await click(button('주문 취소') as HTMLElement)

    const group = within(confirmGroup() as HTMLElement)
    expect(group.getByText('이 주문을 취소할까요? 남은 상품이 모두 취소됩니다.')).toBeTruthy()
    expect(group.getByRole('button', { name: '취소하기' })).toBeTruthy()
    expect(group.getByRole('button', { name: '돌아가기' })).toBeTruthy()
    expect(confirmGroup()?.textContent).not.toMatch(/\d|원/)
    expect(cancel).not.toHaveBeenCalled()
  })

  it('돌아가기를 누르면 요청 없이 닫혀 주문 취소 버튼으로 돌아간다', async () => {
    const cancel = vi.fn<Cancel>()
    renderControl(cancel)

    await click(button('주문 취소') as HTMLElement)
    await click(button('돌아가기') as HTMLElement)

    expect(confirmGroup()).toBeNull()
    expect(button('주문 취소')).toBeTruthy()
    expect(cancel).not.toHaveBeenCalled()
  })

  it('취소하기를 눌러야 그 주문의 취소를 보내고, 결과를 받으면 확인을 닫는다', async () => {
    const { cancel, settle } = heldCancel()
    renderControl(cancel)

    await openAndConfirm()

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalledWith(ORDER_ID)
    expect(confirmGroup()).toBeTruthy()

    await settle(succeeded('PENDING'))

    expect(confirmGroup()).toBeNull()
  })

  it('이 페이지에서 취소를 보내는 중이면 주문 취소가 눌리지 않는다', () => {
    renderControl(vi.fn<Cancel>(), true)

    expect((button('주문 취소') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('보내는 중', () => {
  it('취소하기는 로딩 표시가 되고, 취소하기와 돌아가기가 눌리지 않으며, 결과를 받으면 다시 눌린다', async () => {
    const { cancel, settle } = heldCancel()
    renderWithProviders(<SendingPage cancel={cancel} />)

    await openAndConfirm()

    const confirm = button('취소하기') as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    expect(confirm.querySelector('svg.animate-spin')).not.toBeNull()
    expect((button('돌아가기') as HTMLButtonElement).disabled).toBe(true)

    await settle(UNKNOWN)

    expect((button('주문 취소') as HTMLButtonElement).disabled).toBe(false)
  })

  it('보내지 않고 끝난 누름은 알리지 않고 확인도 닫지 않는다', async () => {
    renderControl(resolved({ kind: 'notSent' }))

    await openAndConfirm()

    expect(confirmGroup()).toBeTruthy()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('연달아 눌러 두 번째가 보내지 않고 끝나도 처음 누름의 결과만 한 번 알린다', async () => {
    const { cancel, settle } = heldCancel()
    cancel.mockImplementationOnce(cancel.getMockImplementation()!).mockResolvedValueOnce({ kind: 'notSent' })
    renderControl(cancel)

    await openAndConfirm()
    await click(button('취소하기') as HTMLElement)
    expect(confirmGroup()).toBeTruthy()

    await settle(succeeded('SUCCEEDED'))

    expect(showResult).toHaveBeenCalledTimes(1)
  })
})

describe('결과 안내', () => {
  it('취소하기를 누를 때 페이지를 지켜보기 시작하고, 받아들여지면 받은 응답을 페이지에 넘기며 스스로 알리지 않는다', async () => {
    const { cancel, settle } = heldCancel()
    renderControl(cancel)

    await click(button('주문 취소') as HTMLElement)
    expect(trackCancel).not.toHaveBeenCalled()
    await click(button('취소하기') as HTMLElement)
    expect(trackCancel).toHaveBeenCalledTimes(1)
    expect(showResult).not.toHaveBeenCalled()

    await settle(succeeded('PENDING'))

    expect(showResult).toHaveBeenCalledExactlyOnceWith({
      orderId: ORDER_ID,
      status: 'CANCELED',
      refundStatus: 'PENDING',
      refundedAmount: 58000,
      remainingAmount: 0,
    })
    expect(trackCancel).toHaveBeenCalledTimes(1)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it.each([
    ['INVALID_REQUEST', '요청을 처리할 수 없습니다.'],
    ['CANCEL_ITEMS_INVALID', '요청을 처리할 수 없습니다.'],
    ['ORDER_NOT_FOUND', '주문을 찾을 수 없습니다.'],
    ['CANCEL_IDEMPOTENCY_KEY_CONFLICT', '주문을 취소하지 못했습니다.'],
    ['ORDER_NOT_CANCELLABLE', '이미 취소됐거나 취소할 수 없는 주문입니다.'],
    ['CANCEL_QUANTITY_EXCEEDED', '남은 수량이 바뀌었습니다.'],
    ['FORBIDDEN', '주문을 취소하지 못했습니다.'],
    ['REFUND_NOT_FOUND', '주문을 취소하지 못했습니다.'],
    ['REFUND_NOT_RETRYABLE', '주문을 취소하지 못했습니다.'],
  ] as const)('%s로 거절되면 "%s"와 주문 내역 버튼을 알린다', async (code, message) => {
    renderControl(resolved(rejected(code)))

    await openAndConfirm()

    expect(vi.mocked(toast.error).mock.lastCall?.[0]).toBe(message)
    expect(actionOf(toast.error)?.label).toBe('주문 내역')
    expect(confirmGroup()).toBeNull()
    expect(showResult).not.toHaveBeenCalled()
  })

  it('결과를 모르면 확인하지 못했다는 안내와 주문 내역 버튼을 알린다', async () => {
    renderControl(resolved(UNKNOWN))

    await openAndConfirm()

    expect(vi.mocked(toast.warning).mock.lastCall?.[0]).toBe(
      '취소됐는지 확인하지 못했습니다. 주문 내역을 다시 확인해 주세요.',
    )
    expect(actionOf(toast.warning)?.label).toBe('주문 내역')
    expect(showResult).not.toHaveBeenCalled()
  })

  it('로그인 필요 응답은 toast로 알리지 않는다', async () => {
    renderControl(resolved(rejected('UNAUTHORIZED')))

    await openAndConfirm()

    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it.each([
    ['받아들여진 취소', succeeded('SUCCEEDED', false)],
    ['거절된 취소', { kind: 'rejected', code: 'ORDER_NOT_CANCELLABLE', bySignedInMember: false } as const],
    ['결과를 모르는 취소', { kind: 'unknown', bySignedInMember: false } as const],
  ])('보낸 회원이 로그아웃했거나 바뀌었으면 %s를 알리지 않는다', async (_, outcome) => {
    renderControl(resolved(outcome))

    await openAndConfirm()

    expect(showResult).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('보내는 중에 화면을 떠나도 결과를 알리고, 주문 내역 버튼은 페이지를 새로 불러오지 않고 주문 내역으로 간다', async () => {
    const { cancel, settle } = heldCancel()
    const { router } = renderControl(cancel)
    await openAndConfirm()

    await act(async () => {
      await router.navigate('/')
    })
    expect(screen.getByText('상품 목록 화면')).toBeTruthy()

    await settle(UNKNOWN)
    const action = actionOf(toast.warning)
    await act(async () => {
      action?.onClick({})
    })

    expect(router.state.location.pathname).toBe('/orders')
    expect(screen.getByText('주문 내역 화면')).toBeTruthy()
  })
})
