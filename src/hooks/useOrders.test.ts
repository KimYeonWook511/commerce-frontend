import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager, type QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginError } from '../api/client'
import { MalformedResponseError, NoResponseError, RequestAbandonedError } from '../api/errors'
import {
  type AbandonedOrder,
  type CreateOrderRequest,
  type CreatedOrder,
  type InProgressOrder,
  type OrderCancelResult,
  type OrderHistoryDetail,
  type OrderHistoryEntry,
  type OrderHistoryPage,
} from '../api/orders'
import { type Payment } from '../api/payments'
import { addMockOrder, findMockOrder, resetMockOrders } from '../mocks/orders'
import { resetMockProducts } from '../mocks/products'
import { useAuthStore } from '../store/authStore'
import { useCancelKeyStore } from '../store/cancelKeyStore'
import { usePaymentApprovalStore } from '../store/paymentApprovalStore'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler, type Path } from '../test/authServer'
import { loginAnswer, signIn, signOut } from '../test/member'
import {
  ABANDON_ORDER,
  APPROVE_PAYMENT,
  CANCEL_ORDER,
  CREATE_ORDER,
  GET_ORDER_DETAIL,
  GET_ORDER_HISTORY,
  GET_PAYMENT,
  IN_PROGRESS_ORDER,
  abandonRequests,
  abandonedIdOf,
  abandonedOrderAnswer,
  approveRequests,
  cancelKeys,
  cancelRequests,
  canceledIds,
  canceledOrderAnswer,
  createRequests,
  createdOrderAnswer,
  detailIds,
  detailRequests,
  historyQueries,
  historyRequests,
  inProgressOrderAnswer,
  inProgressRequests,
  loseCancelAnswers,
  orderDetailAnswer,
  orderErrorAnswer,
  orderHistoryAnswer,
  orderKeys,
  paymentAnswer,
} from '../test/orders'
import { renderHookWithProviders } from '../test/render'
import {
  orderFailureOf,
  ordersQueryKey,
  useAbandonOrder,
  useCancelOrder,
  useCreateOrder,
  useInProgressOrder,
  useOrderDetail,
  useOrderHistory,
  type CancelOrderOutcome,
  type CreateOrderVariables,
} from './useOrders'
import { usePaymentApproval } from './usePayments'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const REISSUE = '/auth/reissue'
const ORDER: InProgressOrder = {
  orderId: 7,
  totalPrice: 15000,
  orderSource: 'DIRECT',
  items: [{ productId: 1, productName: '상품', unitPrice: 15000, quantity: 1 }],
}
const OTHER_ORDER: InProgressOrder = { ...ORDER, orderId: 8 }
const EMPTY_LIST: OrderHistoryPage = { orders: [], nextCursor: null }
const CREATE_BODY: CreateOrderRequest = {
  items: [{ productId: 1, quantity: 2 }],
  expectedAmount: 30000,
  orderSource: 'DIRECT',
}
const CREATE_VARIABLES: CreateOrderVariables = { body: CREATE_BODY, idempotencyKey: 'order-key-1' }
const CREATED: CreatedOrder = { orderId: 7, totalPrice: 30000, status: 'INIT' }
const ABANDONED: AbandonedOrder = { orderId: 7, status: 'CANCELED' }

/** 로그인 기록을 뺀 저장소의 키 */
const recordNames = () =>
  Object.keys(localStorage)
    .filter((name) => name !== 'login')
    .sort()

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

/** 주문이 바뀌면 다시 불러야 할 query를 미리 채운다. */
const invalidatedKeys = (queryClient: QueryClient) => {
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  return () => invalidate.mock.calls.map(([filters]) => filters?.queryKey)
}
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  signIn(BUYER)
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

describe('orderFailureOf', () => {
  it.each([
    ['로그인이 끝났다는 오류', new LoginError('ended'), 'retryable'],
    ['로그인한 회원이 바뀌었다는 오류', new LoginError('changed'), 'retryable'],
    ['로그인을 확인하지 못했다는 오류', new LoginError('unavailable'), 'retryable'],
    ['응답을 받지 못했다는 오류', new NoResponseError(), 'retryable'],
    ['화면이 사라져 보내지 않았다는 오류', new RequestAbandonedError(), 'retryable'],
    ['모양이 어긋난 응답', new MalformedResponseError(), 'other'],
  ])('%s를 세 요청 모두 정한 대로 나눈다', (_, error, kind) => {
    for (const request of ['create', 'inProgress', 'abandon'] as const) {
      expect(orderFailureOf(request, error)).toEqual({ kind })
    }
  })
})

const inProgress = (order: unknown) => answerWith(IN_PROGRESS_ORDER, inProgressOrderAnswer(order))

/** `path`로 온 요청마다 `answer`로 답한다. */
const alwaysAnswer = (path: Path, answer: Answer) => handleWith(path, async () => answer)

/** access token이 만료돼 다음 요청은 재발급부터 한다. */
const expireToken = () => act(() => useAuthStore.setState({ accessTokenExpiresAt: Date.now() }))

const reissues = () => sentRequests().filter(({ url }) => url.endsWith(REISSUE))

/** 재발급의 답을 돌려준 함수를 부를 때까지 붙잡는다. */
const holdReissue = () => {
  let release!: () => void
  handleWith(REISSUE, () => new Promise((resolve) => (release = () => resolve(loginAnswer(BUYER)))))
  return async () => {
    release()
    await advance(0)
  }
}

describe('useInProgressOrder', () => {
  it('조회할지가 거짓이면 조회하지 않는다', async () => {
    renderHookWithProviders(() => useInProgressOrder(false))

    await advance(10_000)

    expect(sentRequests()).toHaveLength(0)
  })

  it('로그인하지 않았으면 조회하지 않고, 다시 조회해도 서버로 보내지 않는다', async () => {
    signOut()
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))
    await advance(10_000)
    expect(result.current.fetchStatus).toBe('idle')

    act(() => {
      void result.current.refetch()
    })
    await advance(60_000)

    expect(result.current.isError).toBe(true)
    expect(sentRequests()).toHaveLength(0)
  })

  it('진행 중인 주문이 없으면 null을 건넨다', async () => {
    inProgress(null)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(0)

    expect(result.current.isFetchedAfterMount).toBe(true)
    expect(result.current.data).toBeNull()
  })

  it('앞서 받은 결과가 cache에 있어도 이 화면을 연 뒤의 조회가 끝나야 끝났다고 건넨다', async () => {
    inProgress({ ...ORDER, pendingPaymentNumber: 'pay_1' })
    const first = renderHookWithProviders(() => useInProgressOrder(true))
    await advance(0)
    first.unmount()

    inProgress(ORDER)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true), { queryClient: first.queryClient })
    expect(result.current.data).toEqual({ ...ORDER, pendingPaymentNumber: 'pay_1' })
    expect(result.current.isFetchedAfterMount).toBe(false)

    await advance(0)
    expect(inProgressRequests()).toHaveLength(2)
    expect(result.current.isFetchedAfterMount).toBe(true)
    expect(result.current.data).toEqual(ORDER)
  })

  it('조회가 실패하면 3초 간격으로 최대 3번 다시 부르고 그래도 실패하면 실패를 건넨다', async () => {
    handleWith(IN_PROGRESS_ORDER, disconnect)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(0)
    expect(inProgressRequests()).toHaveLength(1)
    await advance(2_999)
    expect(inProgressRequests()).toHaveLength(1)
    await advance(1)
    expect(inProgressRequests()).toHaveLength(2)
    await advance(3_000)
    expect(result.current.isError).toBe(false)

    await advance(3_000)
    expect(inProgressRequests()).toHaveLength(4)
    expect(result.current.isError).toBe(true)

    await advance(60_000)
    expect(inProgressRequests()).toHaveLength(4)
  })

  it('4xx 응답은 다시 부르지 않고 실패를 건넨다', async () => {
    alwaysAnswer(IN_PROGRESS_ORDER, { status: 403, body: { code: 'FORBIDDEN', message: '실패', data: null } })
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(60_000)

    expect(inProgressRequests()).toHaveLength(1)
    expect(result.current.isError).toBe(true)
  })

  it('다시 부른 조회가 답을 받으면 멈춘다', async () => {
    answerWith(IN_PROGRESS_ORDER, disconnect, inProgressOrderAnswer(ORDER))
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(60_000)

    expect(inProgressRequests()).toHaveLength(2)
    expect(result.current.data).toEqual(ORDER)
  })

  it('탭으로 돌아와도 다시 조회하지 않는다', async () => {
    inProgress(ORDER)
    renderHookWithProviders(() => useInProgressOrder(true))
    await advance(0)

    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await advance(0)

    expect(inProgressRequests()).toHaveLength(1)
  })

  it('회원이 바뀌면 앞 회원 key의 cache를 읽지 않고 새 회원의 것으로 다시 조회한다', async () => {
    handleWith(IN_PROGRESS_ORDER, async () =>
      inProgressOrderAnswer(useAuthStore.getState().user?.email === BUYER ? ORDER : OTHER_ORDER),
    )
    const { result, queryClient } = renderHookWithProviders(() => useInProgressOrder(true))
    await advance(0)
    expect(result.current.data).toEqual(ORDER)

    act(() => signIn(OTHER_BUYER))
    expect(result.current.data).toBeUndefined()

    await advance(0)
    expect(inProgressRequests()).toHaveLength(2)
    expect(result.current.data).toEqual(OTHER_ORDER)
    expect(queryClient.getQueryData(['orders', BUYER, 'inProgress'])).toBeUndefined()
  })
})

describe('useInProgressOrder 재시도 선택', () => {
  it('none이면 조회가 실패해도 다시 부르지 않고 실패를 건넨다', async () => {
    handleWith(IN_PROGRESS_ORDER, disconnect)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'none'))

    await advance(0)
    expect(result.current.isError).toBe(true)
    expect(result.current.isOther).toBe(false)

    await advance(60_000)
    expect(inProgressRequests()).toHaveLength(1)
  })

  it('requery면 3초 간격으로 3번 다시 부르고 그래도 실패하면 실패를 건넨다', async () => {
    alwaysAnswer(IN_PROGRESS_ORDER, orderErrorAnswer('INTERNAL_ERROR'))
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'requery'))

    await advance(0)
    expect(inProgressRequests()).toHaveLength(1)
    await advance(2_999)
    expect(inProgressRequests()).toHaveLength(1)
    await advance(1)
    expect(inProgressRequests()).toHaveLength(2)
    await advance(6_000)
    expect(inProgressRequests()).toHaveLength(4)
    expect(result.current.isError).toBe(true)

    await advance(60_000)
    expect(inProgressRequests()).toHaveLength(4)
  })

  it('requery여도 계약에 없는 code는 다시 부르지 않고 그 밖으로 건넨다', async () => {
    alwaysAnswer(IN_PROGRESS_ORDER, orderErrorAnswer('SOMETHING_NEW'))
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'requery'))

    await advance(60_000)

    expect(inProgressRequests()).toHaveLength(1)
    expect(result.current.isOther).toBe(true)
  })

  it('requery여도 로그인을 확인하지 못해 실패한 조회는 다시 부르지 않는다', async () => {
    handleWith(REISSUE, disconnect)
    expireToken()
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(9_000)
    expect(result.current.isError).toBe(true)
    expect(result.current.isOther).toBe(false)

    await advance(60_000)
    expect(reissues()).toHaveLength(4)
    expect(inProgressRequests()).toHaveLength(0)
  })

  it('주문 경로가 계약에 없는 응답은 그 밖으로 건넨다', async () => {
    inProgress({ ...ORDER, orderSource: 'GIFT' })
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'none'))

    await advance(0)

    expect(result.current.isError).toBe(true)
    expect(result.current.isOther).toBe(true)
  })

  it('none은 오프라인이어도 미루지 않고 바로 부른다', async () => {
    onlineManager.setOnline(false)
    inProgress(ORDER)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'none'))

    await advance(0)

    expect(inProgressRequests()).toHaveLength(1)
    expect(result.current.data).toEqual(ORDER)
  })

  it('고르지 않으면 requery라 오프라인이어도 미루지 않고 바로 부르고 다시 부른다', async () => {
    onlineManager.setOnline(false)
    answerWith(IN_PROGRESS_ORDER, disconnect, inProgressOrderAnswer(ORDER))
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(0)
    expect(inProgressRequests()).toHaveLength(1)
    await advance(3_000)

    expect(inProgressRequests()).toHaveLength(2)
    expect(result.current.data).toEqual(ORDER)
  })

  it('requery로 다시 부르기를 기다리던 화면이 사라지면 남은 재시도를 보내지 않는다', async () => {
    handleWith(IN_PROGRESS_ORDER, disconnect)
    const { unmount } = renderHookWithProviders(() => useInProgressOrder(true, 'requery'))
    await advance(3_000)
    expect(inProgressRequests()).toHaveLength(2)

    unmount()
    await advance(60_000)

    expect(inProgressRequests()).toHaveLength(2)
  })
})

describe('useCreateOrder', () => {
  const send = (result: { current: ReturnType<typeof useCreateOrder> }) =>
    act(() => {
      result.current.mutate(CREATE_VARIABLES)
    })

  it('요청 본문과 주문 멱등 키를 서버로 보내고 만든 주문을 건넨다', async () => {
    answerWith(CREATE_ORDER, createdOrderAnswer(CREATED))
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(0)

    expect(createRequests().map(({ body }) => body)).toEqual([CREATE_BODY])
    expect(orderKeys()).toEqual(['order-key-1'])
    expect(result.current.data).toEqual(CREATED)
    expect(result.current.isResultUnknown).toBe(false)
  })

  it('응답을 못 받으면 같은 키와 본문으로 3초 간격으로 최대 3번 다시 보내고 그래도 모르면 결과를 모른다고 건넨다', async () => {
    handleWith(CREATE_ORDER, disconnect)
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(0)
    expect(createRequests()).toHaveLength(1)
    await advance(2_999)
    expect(createRequests()).toHaveLength(1)
    await advance(1)
    expect(createRequests()).toHaveLength(2)
    expect(result.current.isPending).toBe(true)

    await advance(6_000)
    expect(createRequests().map(({ body }) => body)).toEqual(Array(4).fill(CREATE_BODY))
    expect(orderKeys()).toEqual(Array(4).fill('order-key-1'))
    expect(result.current.isResultUnknown).toBe(true)
    expect(result.current.rejectedCode).toBeNull()

    await advance(60_000)
    expect(createRequests()).toHaveLength(4)
  })

  it('10초 동안 답이 없으면 응답을 못 받은 것으로 보고 3초 뒤 다시 보낸다', async () => {
    answerWith(CREATE_ORDER, NO_ANSWER, createdOrderAnswer(CREATED))
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(12_999)
    expect(createRequests()).toHaveLength(1)
    await advance(1)

    expect(orderKeys()).toEqual(['order-key-1', 'order-key-1'])
    expect(result.current.data).toEqual(CREATED)
  })

  it('INTERNAL_ERROR 뒤 다시 보낸 요청이 답을 받으면 그 주문을 건넨다', async () => {
    answerWith(CREATE_ORDER, orderErrorAnswer('INTERNAL_ERROR'), createdOrderAnswer(CREATED))
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(3_000)

    expect(createRequests()).toHaveLength(2)
    expect(result.current.data).toEqual(CREATED)
  })

  it('계약의 거부는 다시 보내지 않고 거절 코드를 건넨다', async () => {
    alwaysAnswer(CREATE_ORDER, orderErrorAnswer('ORDER_OUT_OF_STOCK'))
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(60_000)

    expect(createRequests()).toHaveLength(1)
    expect(result.current.rejectedCode).toBe('ORDER_OUT_OF_STOCK')
    expect(result.current.isResultUnknown).toBe(false)
    expect(result.current.isOther).toBe(false)
  })

  it('계약에 없는 code나 주문 상태는 다시 보내지 않고 그 밖으로 건넨다', async () => {
    answerWith(CREATE_ORDER, orderErrorAnswer('PAYMENT_NOT_FOUND'))
    const unknownCode = renderHookWithProviders(() => useCreateOrder())
    send(unknownCode.result)
    await advance(60_000)
    expect(unknownCode.result.current.isOther).toBe(true)

    answerWith(CREATE_ORDER, createdOrderAnswer({ ...CREATED, status: 'RECEIVED' }))
    const unknownStatus = renderHookWithProviders(() => useCreateOrder())
    send(unknownStatus.result)
    await advance(60_000)
    expect(unknownStatus.result.current.isOther).toBe(true)
    expect(unknownStatus.result.current.data).toBeUndefined()

    expect(createRequests()).toHaveLength(2)
  })

  it('재발급한 뒤에도 로그인 필요 응답이면 같은 키로 한 번만 더 보내고 결과를 모른다고 건넨다', async () => {
    alwaysAnswer(REISSUE, loginAnswer(BUYER))
    alwaysAnswer(CREATE_ORDER, orderErrorAnswer('UNAUTHORIZED'))
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(60_000)

    expect(orderKeys()).toEqual(['order-key-1', 'order-key-1'])
    expect(result.current.isResultUnknown).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
  })

  it('로그인을 확인하지 못하면 보내지 않고 결과를 모른다고 건넨다', async () => {
    handleWith(REISSUE, disconnect)
    expireToken()
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(60_000)

    expect(reissues()).toHaveLength(4)
    expect(createRequests()).toHaveLength(0)
    expect(result.current.isResultUnknown).toBe(true)
  })

  it('오프라인이어도 미루지 않고 바로 보내고 다시 보낸다', async () => {
    onlineManager.setOnline(false)
    answerWith(CREATE_ORDER, disconnect, createdOrderAnswer(CREATED))
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(0)
    expect(createRequests()).toHaveLength(1)
    await advance(3_000)

    expect(createRequests()).toHaveLength(2)
    expect(result.current.data).toEqual(CREATED)
  })

  it('다시 보내기를 기다리던 화면이 사라지면 남은 재시도를 보내지 않는다', async () => {
    handleWith(CREATE_ORDER, disconnect)
    const { result, unmount } = renderHookWithProviders(() => useCreateOrder())
    send(result)
    await advance(3_000)
    expect(createRequests()).toHaveLength(2)

    unmount()
    await advance(60_000)

    expect(createRequests()).toHaveLength(2)
  })

  it('재발급을 기다리는 동안 화면이 사라지면 재발급이 끝나도 보내지 않는다', async () => {
    const release = holdReissue()
    expireToken()
    const { result, unmount } = renderHookWithProviders(() => useCreateOrder())
    send(result)
    await advance(0)
    expect(reissues()).toHaveLength(1)

    unmount()
    await release()
    await advance(60_000)

    expect(createRequests()).toHaveLength(0)
  })

  it('주문 생성 뒤 회원의 주문만 새로 부르게 하고 상품은 다시 부르지 않는다', async () => {
    answerWith(CREATE_ORDER, createdOrderAnswer(CREATED))
    const { result, queryClient } = renderHookWithProviders(() => useCreateOrder())
    const keys = invalidatedKeys(queryClient)

    send(result)
    await advance(0)

    expect(keys()).toEqual([ordersQueryKey(BUYER)])
  })
})

describe('useAbandonOrder', () => {
  const send = (result: { current: ReturnType<typeof useAbandonOrder> }) =>
    act(() => {
      result.current.mutate(7)
    })

  const abandonedIds = () => abandonRequests().map(abandonedIdOf)

  it('주문 번호를 서버로 보내고 포기한 주문을 건넨다', async () => {
    answerWith(ABANDON_ORDER, abandonedOrderAnswer(ABANDONED))
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(0)

    expect(abandonedIds()).toEqual([7])
    expect(result.current.data).toEqual(ABANDONED)
  })

  it.each<[string, Handler]>([
    ['응답을 못 받으면', disconnect],
    ['INTERNAL_ERROR를 받으면', async () => orderErrorAnswer('INTERNAL_ERROR')],
  ])('%s 같은 주문 번호로 3초 간격으로 최대 3번 다시 보내고 그래도 모르면 결과를 모른다고 건넨다', async (_, answer) => {
    handleWith(ABANDON_ORDER, answer)
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(0)
    expect(abandonRequests()).toHaveLength(1)
    await advance(2_999)
    expect(abandonRequests()).toHaveLength(1)
    await advance(1)
    expect(abandonRequests()).toHaveLength(2)

    await advance(6_000)
    expect(abandonedIds()).toEqual([7, 7, 7, 7])
    expect(result.current.isResultUnknown).toBe(true)

    await advance(60_000)
    expect(abandonRequests()).toHaveLength(4)
  })

  it('계약의 거부는 다시 보내지 않고 거절 코드를 건넨다', async () => {
    alwaysAnswer(ABANDON_ORDER, orderErrorAnswer('PAYMENT_RESULT_PENDING'))
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(60_000)

    expect(abandonRequests()).toHaveLength(1)
    expect(result.current.rejectedCode).toBe('PAYMENT_RESULT_PENDING')
  })

  it('요청한 것과 다른 주문 번호의 응답은 그 밖으로 건넨다', async () => {
    alwaysAnswer(ABANDON_ORDER, abandonedOrderAnswer({ ...ABANDONED, orderId: 8 }))
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(60_000)

    expect(abandonRequests()).toHaveLength(1)
    expect(result.current.isOther).toBe(true)
    expect(result.current.data).toBeUndefined()
  })

  it('로그인을 확인하지 못하면 보내지 않고 결과를 모른다고 건넨다', async () => {
    handleWith(REISSUE, disconnect)
    expireToken()
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(60_000)

    expect(reissues()).toHaveLength(4)
    expect(abandonRequests()).toHaveLength(0)
    expect(result.current.isResultUnknown).toBe(true)
  })

  it('오프라인이어도 미루지 않고 바로 보낸다', async () => {
    onlineManager.setOnline(false)
    answerWith(ABANDON_ORDER, abandonedOrderAnswer(ABANDONED))
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(0)

    expect(abandonRequests()).toHaveLength(1)
    expect(result.current.data).toEqual(ABANDONED)
  })

  it('다시 보내기를 기다리던 화면이 사라지면 남은 재시도를 보내지 않는다', async () => {
    handleWith(ABANDON_ORDER, disconnect)
    const { result, unmount } = renderHookWithProviders(() => useAbandonOrder())
    send(result)
    await advance(0)
    expect(abandonRequests()).toHaveLength(1)

    unmount()
    await advance(60_000)

    expect(abandonRequests()).toHaveLength(1)
  })

  it('재발급을 기다리는 동안 화면이 사라지면 재발급이 끝나도 보내지 않는다', async () => {
    const release = holdReissue()
    expireToken()
    const { result, unmount } = renderHookWithProviders(() => useAbandonOrder())
    send(result)
    await advance(0)
    expect(reissues()).toHaveLength(1)

    unmount()
    await release()
    await advance(60_000)

    expect(abandonRequests()).toHaveLength(0)
  })

  it('포기 뒤 회원의 주문만 새로 부르게 하고 상품은 다시 부르지 않는다', async () => {
    answerWith(ABANDON_ORDER, abandonedOrderAnswer(ABANDONED))
    const { result, queryClient } = renderHookWithProviders(() => useAbandonOrder())
    const keys = invalidatedKeys(queryClient)

    send(result)
    await advance(0)

    expect(keys()).toEqual([ordersQueryKey(BUYER)])
  })
})

const ENTRY: OrderHistoryEntry = {
  orderId: 7,
  orderedAt: '2026-12-16T10:05:00+09:00',
  totalPrice: 15000,
  productName: '상품',
  itemCount: 1,
  historyStatus: 'PAID',
  cancelRefund: null,
  rejectedRefund: null,
}
const DETAIL: OrderHistoryDetail = {
  ...ENTRY,
  items: [{ orderItemId: 1, productId: 1, productName: '상품', unitPrice: 15000, quantity: 1, cancelledQuantity: 0 }],
}
const OTHER_DETAIL: OrderHistoryDetail = { ...DETAIL, orderId: 8 }
const CANCELED: OrderCancelResult = {
  orderId: 7,
  status: 'CANCELED',
  refundStatus: 'PENDING',
  refundedAmount: 15000,
  remainingAmount: 0,
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

/** 목록 조회마다 `page`로 답한다. */
const answerHistory = (page: unknown) => alwaysAnswer(GET_ORDER_HISTORY, orderHistoryAnswer(page))

/** 주문 상세 조회마다 `order`로 답한다. */
const answerDetail = (order: unknown) => alwaysAnswer(GET_ORDER_DETAIL, orderDetailAnswer(order))

/** 취소마다 `result`로 답한다. */
const answerCancel = (result: unknown = CANCELED) => alwaysAnswer(CANCEL_ORDER, canceledOrderAnswer(result))
const rejectCancel = (code: string) => alwaysAnswer(CANCEL_ORDER, orderErrorAnswer(code))
const loseCancel = () => handleWith(CANCEL_ORDER, disconnect)

describe('useOrderHistory', () => {
  it('회원이 바뀌면 앞 회원 key의 주문 내역을 읽지 않고 새 회원의 것으로 다시 조회한다', async () => {
    const OTHER_LIST: OrderHistoryPage = { orders: [ENTRY], nextCursor: null }
    handleWith(GET_ORDER_HISTORY, async () =>
      orderHistoryAnswer(useAuthStore.getState().user?.email === BUYER ? EMPTY_LIST : OTHER_LIST),
    )
    const { result, queryClient } = renderHookWithProviders(() => useOrderHistory())
    await advance(0)
    expect(result.current.data?.pages).toEqual([EMPTY_LIST])

    act(() => signIn(OTHER_BUYER))
    expect(result.current.data).toBeUndefined()

    await advance(0)
    expect(historyQueries()).toEqual(['', ''])
    expect(result.current.data?.pages).toEqual([OTHER_LIST])
    expect(queryClient.getQueryData([...ordersQueryKey(BUYER), 'history'])).toBeUndefined()
  })

  it('처음 조회에는 이어 볼 위치를 싣지 않고 더 보기에는 앞 응답의 이어 볼 위치만 실으며 개수는 싣지 않는다', async () => {
    answerWith(
      GET_ORDER_HISTORY,
      orderHistoryAnswer({ orders: [{ ...ENTRY, orderId: 9 }], nextCursor: 9 }),
      orderHistoryAnswer({ orders: [ENTRY], nextCursor: null }),
    )
    const { result } = renderHookWithProviders(() => useOrderHistory())
    await advance(0)
    expect(result.current.hasNextPage).toBe(true)

    act(() => {
      void result.current.fetchNextPage()
    })
    await advance(0)

    expect(historyQueries()).toEqual(['', 'cursor=9'])
    expect(result.current.data?.pages.flatMap((page) => page.orders).map((o) => o.orderId)).toEqual([9, 7])
    expect(result.current.hasNextPage).toBe(false)
  })

  it.each<[string, Handler]>([
    ['응답을 못 받으면', disconnect],
    ['INTERNAL_ERROR면', async () => orderErrorAnswer('INTERNAL_ERROR')],
  ])('%s 3초 간격으로 3번 다시 부르고 그래도 실패하면 실패를 건넨다', async (_, fail) => {
    handleWith(GET_ORDER_HISTORY, fail)
    const { result } = renderHookWithProviders(() => useOrderHistory())

    await advance(0)
    expect(historyRequests()).toHaveLength(1)
    await advance(2_999)
    expect(historyRequests()).toHaveLength(1)
    await advance(1)
    expect(historyRequests()).toHaveLength(2)
    await advance(6_000)
    expect(historyRequests()).toHaveLength(4)
    expect(result.current.isError).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
    expect(result.current.isOther).toBe(false)

    await advance(60_000)
    expect(historyRequests()).toHaveLength(4)
  })

  it('오프라인이어도 미루지 않고 바로 부른다', async () => {
    onlineManager.setOnline(false)
    answerHistory(EMPTY_LIST)
    const { result } = renderHookWithProviders(() => useOrderHistory())

    await advance(0)

    expect(historyRequests()).toHaveLength(1)
    expect(result.current.data?.pages).toEqual([EMPTY_LIST])
  })

  it('계약의 거절은 다시 부르지 않고 거절 코드를 건넨다', async () => {
    alwaysAnswer(GET_ORDER_HISTORY, orderErrorAnswer('INVALID_REQUEST'))
    const { result } = renderHookWithProviders(() => useOrderHistory())

    await advance(60_000)

    expect(historyRequests()).toHaveLength(1)
    expect(result.current.rejectedCode).toBe('INVALID_REQUEST')
    expect(result.current.isOther).toBe(false)
  })

  it('로그인을 확인하지 못해 실패한 조회는 다시 부르지 않는다', async () => {
    handleWith(REISSUE, disconnect)
    expireToken()
    const { result } = renderHookWithProviders(() => useOrderHistory())

    await advance(9_000)
    expect(result.current.isError).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
    expect(result.current.isOther).toBe(false)

    await advance(60_000)
    expect(reissues()).toHaveLength(4)
    expect(historyRequests()).toHaveLength(0)
  })

  it('재발급한 뒤에도 로그인 필요 응답이면 한 번만 더 보내고 실패를 건넨다', async () => {
    alwaysAnswer(GET_ORDER_HISTORY, orderErrorAnswer('UNAUTHORIZED'))
    alwaysAnswer(REISSUE, loginAnswer(BUYER))
    const { result } = renderHookWithProviders(() => useOrderHistory())

    await advance(60_000)

    expect(historyRequests()).toHaveLength(2)
    expect(result.current.isError).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
    expect(result.current.isOther).toBe(false)
  })

  it.each<[string, Answer]>([
    ['목록 조회의 계약에 없는 code', orderErrorAnswer('ORDER_NOT_FOUND')],
    ['계약에 없는 구분', orderHistoryAnswer({ orders: [{ ...ENTRY, historyStatus: 'REFUNDED' }], nextCursor: null })],
    [
      '계약에 없는 환불 상태',
      orderHistoryAnswer({
        orders: [{ ...ENTRY, cancelRefund: { amount: 15000, status: 'FAILED' } }],
        nextCursor: null,
      }),
    ],
    ['모양이 어긋난 이어 볼 위치', orderHistoryAnswer({ orders: [], nextCursor: 'next' })],
  ])('%s를 받으면 다시 부르지 않고 그 밖으로 건넨다', async (_, answer) => {
    alwaysAnswer(GET_ORDER_HISTORY, answer)
    const { result } = renderHookWithProviders(() => useOrderHistory())

    await advance(60_000)

    expect(historyRequests()).toHaveLength(1)
    expect(result.current.isError).toBe(true)
    expect(result.current.isOther).toBe(true)
    expect(result.current.data).toBeUndefined()
  })

  it('화면을 다시 열면 앞서 받은 목록이 있어도 새로 조회한다', async () => {
    answerHistory(EMPTY_LIST)
    const first = renderHookWithProviders(() => useOrderHistory())
    await advance(0)
    first.unmount()

    renderHookWithProviders(() => useOrderHistory(), { queryClient: first.queryClient })
    await advance(0)

    expect(historyRequests()).toHaveLength(2)
  })
})

describe('useOrderDetail', () => {
  it('주문 번호로 서버를 조회해 주문 상세를 건넨다', async () => {
    answerDetail(DETAIL)
    const { result } = renderHookWithProviders(() => useOrderDetail(7))

    await advance(0)

    expect(detailIds()).toEqual([7])
    expect(result.current.data).toEqual(DETAIL)
  })

  it.each([0, NaN, 2 ** 53])('주문 번호가 %s면 서버로 보내지 않고 요청이 잘못됐다는 거절을 건넨다', async (orderId) => {
    const { result } = renderHookWithProviders(() => useOrderDetail(orderId))

    await advance(60_000)

    expect(sentRequests()).toEqual([])
    expect(result.current.rejectedCode).toBe('INVALID_REQUEST')
    expect(result.current.isOther).toBe(false)
  })

  it.each<[string, Handler]>([
    ['응답을 못 받으면', disconnect],
    ['INTERNAL_ERROR면', async () => orderErrorAnswer('INTERNAL_ERROR')],
  ])('%s 3초 간격으로 3번 다시 부르고 그래도 실패하면 실패를 건넨다', async (_, fail) => {
    handleWith(GET_ORDER_DETAIL, fail)
    const { result } = renderHookWithProviders(() => useOrderDetail(7))

    await advance(0)
    expect(detailRequests()).toHaveLength(1)
    await advance(2_999)
    expect(detailRequests()).toHaveLength(1)
    await advance(1)
    expect(detailRequests()).toHaveLength(2)
    await advance(6_000)
    expect(detailRequests()).toHaveLength(4)
    expect(result.current.isError).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
    expect(result.current.isOther).toBe(false)

    await advance(60_000)
    expect(detailRequests()).toHaveLength(4)
  })

  it.each(['ORDER_NOT_FOUND', 'INVALID_REQUEST'] as const)(
    '%s 거절은 다시 부르지 않고 거절 코드를 건넨다',
    async (code) => {
      alwaysAnswer(GET_ORDER_DETAIL, orderErrorAnswer(code))
      const { result } = renderHookWithProviders(() => useOrderDetail(7))

      await advance(60_000)

      expect(detailRequests()).toHaveLength(1)
      expect(result.current.rejectedCode).toBe(code)
      expect(result.current.isOther).toBe(false)
    },
  )

  it('로그인을 확인하지 못해 실패한 조회는 다시 부르지 않는다', async () => {
    handleWith(REISSUE, disconnect)
    expireToken()
    const { result } = renderHookWithProviders(() => useOrderDetail(7))

    await advance(9_000)
    expect(result.current.isError).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
    expect(result.current.isOther).toBe(false)

    await advance(60_000)
    expect(reissues()).toHaveLength(4)
    expect(detailRequests()).toHaveLength(0)
  })

  it('재발급한 뒤에도 로그인 필요 응답이면 한 번만 더 보내고 실패를 건넨다', async () => {
    alwaysAnswer(GET_ORDER_DETAIL, orderErrorAnswer('UNAUTHORIZED'))
    alwaysAnswer(REISSUE, loginAnswer(BUYER))
    const { result } = renderHookWithProviders(() => useOrderDetail(7))

    await advance(60_000)

    expect(detailRequests()).toHaveLength(2)
    expect(result.current.isError).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
    expect(result.current.isOther).toBe(false)
  })

  it.each<[string, Answer]>([
    ['주문 상세 조회의 계약에 없는 code', orderErrorAnswer('ORDER_NOT_CANCELLABLE')],
    ['계약에 없는 구분', orderDetailAnswer({ ...DETAIL, historyStatus: 'REFUNDED' })],
    ['요청한 것과 다른 주문 번호', orderDetailAnswer(OTHER_DETAIL)],
    ['품목이 없는 응답', orderDetailAnswer({ ...DETAIL, items: [] })],
  ])('%s를 받으면 다시 부르지 않고 그 밖으로 건넨다', async (_, answer) => {
    alwaysAnswer(GET_ORDER_DETAIL, answer)
    const { result } = renderHookWithProviders(() => useOrderDetail(7))

    await advance(60_000)

    expect(detailRequests()).toHaveLength(1)
    expect(result.current.isOther).toBe(true)
    expect(result.current.data).toBeUndefined()
  })

  it('화면을 다시 열면 앞서 받은 주문 상세가 있어도 새로 조회한다', async () => {
    answerDetail(DETAIL)
    const first = renderHookWithProviders(() => useOrderDetail(7))
    await advance(0)
    first.unmount()

    renderHookWithProviders(() => useOrderDetail(7), { queryClient: first.queryClient })
    await advance(0)

    expect(detailRequests()).toHaveLength(2)
  })

  it('회원이 바뀌면 앞 회원 key의 주문 상세를 읽지 않고 새 회원의 것으로 다시 조회한다', async () => {
    answerWith(GET_ORDER_DETAIL, orderDetailAnswer(DETAIL), orderErrorAnswer('ORDER_NOT_FOUND'))
    const { result } = renderHookWithProviders(() => useOrderDetail(7))
    await advance(0)
    expect(result.current.data).toEqual(DETAIL)

    act(() => signIn(OTHER_BUYER))
    expect(result.current.data).toBeUndefined()

    await advance(0)
    expect(detailIds()).toEqual([7, 7])
    expect(result.current.rejectedCode).toBe('ORDER_NOT_FOUND')
  })
})

describe('주문 내역 다시 조회', () => {
  const PAYMENT = 'pay_1'
  const SUCCEEDED_PAYMENT: Payment = { paymentNumber: PAYMENT, status: 'SUCCEEDED' }

  it('승인 요청의 응답을 받으면 목록과 주문 상세를 다시 부른다', async () => {
    answerHistory(EMPTY_LIST)
    answerDetail(DETAIL)
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(SUCCEEDED_PAYMENT))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED_PAYMENT))
    const { queryClient } = renderHookWithProviders(() => ({ history: useOrderHistory(), detail: useOrderDetail(7) }))
    await advance(0)
    expect(historyRequests()).toHaveLength(1)
    expect(detailRequests()).toHaveLength(1)

    usePaymentApprovalStore.getState().markToSend(PAYMENT, 7)
    renderHookWithProviders(
      () => usePaymentApproval(PAYMENT, { paymentKey: 'mock.SUCCEEDED.SUCCEEDED.key-1', amount: 15000 }),
      { queryClient },
    )
    await advance(0)

    expect(approveRequests()).toHaveLength(1)
    expect(historyRequests()).toHaveLength(2)
    expect(detailRequests()).toHaveLength(2)
  })

  /** 결제창에서 돌아온 결제 결과 화면처럼 승인 요청을 저절로 한 번 보낸다. */
  const approve = (queryClient: QueryClient) => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED_PAYMENT))
    usePaymentApprovalStore.getState().markToSend(PAYMENT, 7)
    renderHookWithProviders(() => usePaymentApproval(PAYMENT, { paymentKey: 'pg-key-1', amount: 15000 }), {
      queryClient,
    })
  }

  it('승인 응답보다 먼저 나간 목록과 주문 상세의 첫 조회는 늦게 답해도 쓰지 않고 새로 조회한 값을 쓴다', async () => {
    const PENDING_ENTRY: OrderHistoryEntry = { ...ENTRY, historyStatus: 'PENDING' }
    const oldHistory = deferred<Answer>()
    const oldDetail = deferred<Answer>()
    const approval = deferred<Answer>()
    answerWith(GET_ORDER_HISTORY, () => oldHistory.promise)
    answerWith(GET_ORDER_DETAIL, () => oldDetail.promise)
    answerWith(APPROVE_PAYMENT, () => approval.promise)
    answerHistory({ orders: [ENTRY], nextCursor: null })
    answerDetail(DETAIL)
    const { result, queryClient } = renderHookWithProviders(() => ({
      history: useOrderHistory(),
      detail: useOrderDetail(7),
    }))
    approve(queryClient)
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(historyRequests()).toHaveLength(1)
    expect(detailRequests()).toHaveLength(1)

    approval.resolve(paymentAnswer(SUCCEEDED_PAYMENT))
    await advance(0)
    const expectNew = () => {
      expect(historyRequests()).toHaveLength(2)
      expect(detailRequests()).toHaveLength(2)
      expect(result.current.history.data?.pages).toEqual([{ orders: [ENTRY], nextCursor: null }])
      expect(result.current.detail.data).toEqual(DETAIL)
    }
    expectNew()

    oldHistory.resolve(orderHistoryAnswer({ orders: [PENDING_ENTRY], nextCursor: null }))
    oldDetail.resolve(orderDetailAnswer({ ...DETAIL, historyStatus: 'PENDING' }))
    await advance(0)
    expectNew()
  })

  it('승인 요청의 응답을 받아도 돌고 있던 진행 중인 주문의 첫 조회는 버리지 않고 그 답을 쓴다', async () => {
    const held = deferred<Answer>()
    answerWith(IN_PROGRESS_ORDER, () => held.promise)
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(SUCCEEDED_PAYMENT))
    const { result, queryClient } = renderHookWithProviders(() => useInProgressOrder(true))
    approve(queryClient)
    await advance(0)
    expect(approveRequests()).toHaveLength(1)

    held.resolve(inProgressOrderAnswer(null))
    await advance(0)

    expect(inProgressRequests()).toHaveLength(1)
    expect(result.current.data).toBeNull()
  })

  const cancelWithQueries = async () => {
    const { result } = renderHookWithProviders(() => ({
      history: useOrderHistory(),
      detail: useOrderDetail(7),
      cancel: useCancelOrder(),
    }))
    await advance(0)
    act(() => {
      void result.current.cancel.cancel(7)
    })
    await advance(0)
    return result
  }

  it('취소의 응답을 받으면 목록과 주문 상세를 다시 부른다', async () => {
    answerHistory(EMPTY_LIST)
    answerDetail(DETAIL)
    answerCancel()

    await cancelWithQueries()

    expect(cancelRequests()).toHaveLength(1)
    expect(historyRequests()).toHaveLength(2)
    expect(detailRequests()).toHaveLength(2)
  })

  it.each<[string, Answer]>([
    ['성공 응답', canceledOrderAnswer(CANCELED)],
    ['거절', orderErrorAnswer('ORDER_NOT_CANCELLABLE')],
  ])('취소의 %s보다 먼저 나간 목록과 주문 상세의 첫 조회는 늦게 답해도 쓰지 않고 새로 조회한 값을 쓴다', async (_, answer) => {
    const CANCELED_ENTRY: OrderHistoryEntry = {
      ...ENTRY,
      historyStatus: 'CANCELED',
      cancelRefund: { amount: 15000, status: 'PENDING' },
    }
    const CANCELED_DETAIL: OrderHistoryDetail = {
      ...CANCELED_ENTRY,
      items: [{ ...DETAIL.items[0], cancelledQuantity: 1 }],
    }
    const oldHistory = deferred<Answer>()
    const oldDetail = deferred<Answer>()
    const canceled = deferred<Answer>()
    answerWith(GET_ORDER_HISTORY, () => oldHistory.promise)
    answerWith(GET_ORDER_DETAIL, () => oldDetail.promise)
    answerWith(CANCEL_ORDER, () => canceled.promise)
    answerHistory({ orders: [CANCELED_ENTRY], nextCursor: null })
    answerDetail(CANCELED_DETAIL)
    const result = await cancelWithQueries()
    expect(cancelRequests()).toHaveLength(1)
    expect(historyRequests()).toHaveLength(1)
    expect(detailRequests()).toHaveLength(1)

    canceled.resolve(answer)
    await advance(0)
    const expectNew = () => {
      expect(historyRequests()).toHaveLength(2)
      expect(detailRequests()).toHaveLength(2)
      expect(result.current.history.data?.pages).toEqual([{ orders: [CANCELED_ENTRY], nextCursor: null }])
      expect(result.current.detail.data).toEqual(CANCELED_DETAIL)
    }
    expectNew()

    oldHistory.resolve(orderHistoryAnswer({ orders: [ENTRY], nextCursor: null }))
    oldDetail.resolve(orderDetailAnswer(DETAIL))
    await advance(0)
    expectNew()
  })
})

type CancelHook = { current: ReturnType<typeof useCancelOrder> }

/** 취소하기를 누르고 `cancel`의 결과를 돌려준다. */
const press = (result: CancelHook, orderId = 7) => {
  let outcome!: Promise<CancelOrderOutcome>
  act(() => {
    outcome = result.current.cancel(orderId)
  })
  return outcome
}

const UNKNOWN: CancelOrderOutcome = { kind: 'unknown', bySignedInMember: true }

describe('useCancelOrder', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

  /** 보낸 취소가 `count`개이고 모두 같은 취소 멱등 키다. */
  const expectSameKeys = (count: number) => {
    expect(cancelKeys()).toHaveLength(count)
    expect(new Set(cancelKeys()).size).toBe(1)
  }

  it('주문 번호와 새 취소 멱등 키를 본문 없이 보내고 받은 결과를 돌려준다', async () => {
    answerCancel()
    const { result } = renderHookWithProviders(() => useCancelOrder())

    const outcome = press(result)
    await advance(0)

    expect(canceledIds()).toEqual([7])
    expect(cancelRequests()[0].body).toBeUndefined()
    expect(cancelKeys()[0]).toMatch(UUID)
    await expect(outcome).resolves.toEqual({ kind: 'succeeded', result: CANCELED, bySignedInMember: true })
    expect(result.current.isSending).toBe(false)
  })

  it.each<[string, Handler]>([
    ['응답을 못 받으면', disconnect],
    ['INTERNAL_ERROR면', async () => orderErrorAnswer('INTERNAL_ERROR')],
  ])(
    '%s 같은 취소 멱등 키로 3초 간격으로 최대 3번 다시 보내고 그래도 모르면 결과를 모른다고 건넨다',
    async (_, handler) => {
      handleWith(CANCEL_ORDER, handler)
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { result } = renderHookWithProviders(() => useCancelOrder())

      const outcome = press(result)
      await advance(0)
      expect(cancelRequests()).toHaveLength(1)
      await advance(2_999)
      expect(cancelRequests()).toHaveLength(1)
      await advance(1)
      expect(cancelRequests()).toHaveLength(2)
      expect(result.current.isSending).toBe(true)

      await advance(6_000)
      expectSameKeys(4)
      await expect(outcome).resolves.toEqual(UNKNOWN)
      expect(result.current.isSending).toBe(false)
      expect(consoleError).not.toHaveBeenCalled()

      await advance(60_000)
      expect(cancelRequests()).toHaveLength(4)
      consoleError.mockRestore()
    },
  )

  it('10초 동안 답이 없으면 응답을 못 받은 것으로 보고, 네 번 모두 답이 없어도 1분 안에 다 보낸다', async () => {
    alwaysAnswer(CANCEL_ORDER, NO_ANSWER)
    const { result } = renderHookWithProviders(() => useCancelOrder())

    const outcome = press(result)
    await advance(12_999)
    expect(cancelRequests()).toHaveLength(1)
    await advance(1)
    expect(cancelRequests()).toHaveLength(2)
    await advance(36_000)

    expectSameKeys(4)
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it.each<[string, Answer]>([
    ['계약에 없는 code', { status: 409, body: { code: 'PAYMENT_NOT_FOUND', message: BUYER, data: null } }],
    ['계약에 없는 상태', canceledOrderAnswer({ ...CANCELED, status: 'REFUNDED', email: BUYER })],
    ['요청한 것과 다른 주문 번호', canceledOrderAnswer({ ...CANCELED, orderId: 8 })],
  ])(
    '%s의 응답이면 결과를 모르는 것으로 같은 키로 다시 보내고 console에는 응답 값과 토큰, 이메일, 취소 멱등 키 없이 stack만 남긴다',
    async (_, answer) => {
      alwaysAnswer(CANCEL_ORDER, answer)
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { result } = renderHookWithProviders(() => useCancelOrder())

      const outcome = press(result)
      await advance(9_000)

      expectSameKeys(4)
      await expect(outcome).resolves.toEqual(UNKNOWN)
      expect(consoleError).toHaveBeenCalledTimes(4)
      for (const args of consoleError.mock.calls) {
        expect(args).toHaveLength(1)
        expect(typeof args[0]).toBe('string')
        expect(args[0]).not.toMatch(/test-access-token|buyer@example\.com|PAYMENT_NOT_FOUND|REFUNDED/)
        expect(args[0]).not.toContain(cancelKeys()[0])
      }
      consoleError.mockRestore()
    },
  )

  it('결과를 모르고 끝난 뒤 다시 조회가 실패해 다시 불러와도 다시 누르면 같은 취소 멱등 키로 보낸다', async () => {
    answerWith(GET_ORDER_HISTORY, orderHistoryAnswer(EMPTY_LIST))
    handleWith(GET_ORDER_HISTORY, disconnect)
    loseCancel()
    const { result } = renderHookWithProviders(() => ({ history: useOrderHistory(), cancel: useCancelOrder() }))
    await advance(0)
    const cancelHook = {
      get current() {
        return result.current.cancel
      },
    }

    const first = press(cancelHook)
    await advance(9_000)
    await expect(first).resolves.toMatchObject({ kind: 'unknown' })
    await advance(9_000)
    expect(result.current.history.isRefetchError).toBe(true)

    answerHistory(EMPTY_LIST)
    act(() => {
      void result.current.history.refetch()
    })
    await advance(0)
    expect(result.current.history.isRefetchError).toBe(false)

    answerCancel()
    const second = press(cancelHook)
    await advance(0)

    await expect(second).resolves.toMatchObject({ kind: 'succeeded' })
    expectSameKeys(5)
  })

  it('성공 응답을 받으면 그 주문의 취소 멱등 키를 지워 다시 누르면 새 키로 보낸다', async () => {
    answerCancel()
    const { result } = renderHookWithProviders(() => useCancelOrder())

    press(result)
    await advance(0)
    press(result)
    await advance(0)

    const [firstKey, secondKey] = cancelKeys()
    expect(secondKey).toMatch(UUID)
    expect(secondKey).not.toBe(firstKey)
  })

  it.each([
    'INVALID_REQUEST',
    'ORDER_NOT_FOUND',
    'CANCEL_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_NOT_CANCELLABLE',
    'CANCEL_ITEMS_INVALID',
    'CANCEL_QUANTITY_EXCEEDED',
    'FORBIDDEN',
    'REFUND_NOT_FOUND',
    'REFUND_NOT_RETRYABLE',
  ] as const)(
    '결과를 모르던 취소가 %s 거절을 받으면 다시 보내지 않고 키를 지워 다시 누르면 새 키로 보낸다',
    async (code) => {
      answerWith(CANCEL_ORDER, disconnect, orderErrorAnswer(code))
      const { result } = renderHookWithProviders(() => useCancelOrder())

      const outcome = press(result)
      await advance(60_000)
      expect(cancelRequests()).toHaveLength(2)
      await expect(outcome).resolves.toEqual({ kind: 'rejected', code, bySignedInMember: true })

      answerCancel()
      press(result)
      await advance(0)

      const [firstKey, retriedKey, nextKey] = cancelKeys()
      expect(retriedKey).toBe(firstKey)
      expect(nextKey).toMatch(UUID)
      expect(nextKey).not.toBe(firstKey)
    },
  )

  it('재발급한 뒤 다시 보낸 취소도 로그인 필요 응답을 받으면 더 보내지 않고 결과를 모른다고 건네며, 다시 누르면 같은 키로 보낸다', async () => {
    alwaysAnswer(REISSUE, loginAnswer(BUYER))
    alwaysAnswer(CANCEL_ORDER, orderErrorAnswer('UNAUTHORIZED'))
    const { result } = renderHookWithProviders(() => useCancelOrder())

    const outcome = press(result)
    await advance(0)
    expect(result.current.isSending).toBe(false)
    await expect(outcome).resolves.toEqual(UNKNOWN)
    await advance(60_000)
    expect(reissues()).toHaveLength(1)
    expectSameKeys(2)
    expect(recordNames()).toEqual([`orderCancelKey:7:${cancelKeys()[0]}`])

    answerCancel()
    press(result)
    await advance(0)

    expectSameKeys(3)
  })

  it('로그인을 확인하지 못하면 취소를 저절로 다시 보내지 않고 바로 결과를 모른다고 건네며, 다시 누르면 같은 키로 보낸다', async () => {
    handleWith(REISSUE, disconnect)
    answerWith(CANCEL_ORDER, orderErrorAnswer('UNAUTHORIZED'))
    const { result } = renderHookWithProviders(() => useCancelOrder())

    const outcome = press(result)
    // 재발급을 3초 간격으로 3번 다시 보내 본 때다.
    await advance(9_000)
    expect(reissues()).toHaveLength(4)
    expect(result.current.isSending).toBe(false)
    await expect(outcome).resolves.toEqual(UNKNOWN)
    await advance(60_000)
    expect(cancelRequests()).toHaveLength(1)
    expect(recordNames()).toEqual([`orderCancelKey:7:${cancelKeys()[0]}`])

    alwaysAnswer(REISSUE, loginAnswer(BUYER))
    answerCancel()
    press(result)
    await advance(0)

    expectSameKeys(2)
  })

  it('주문마다 따로 기억해 결과를 모르는 주문의 키를 다른 주문에 쓰지 않는다', async () => {
    loseCancel()
    const { result } = renderHookWithProviders(() => useCancelOrder())
    press(result, 7)
    await advance(9_000)

    answerCancel({ ...CANCELED, orderId: 8 })
    press(result, 8)
    await advance(0)

    expect(canceledIds()).toEqual([7, 7, 7, 7, 8])
    expect(cancelKeys()[4]).not.toBe(cancelKeys()[0])
  })

  it('응답 전에 같은 순간 두 번 부르면 한 번만 보내고 두 번째는 보내지 않았다고 건넨다', async () => {
    const answer = deferred<Answer>()
    answerWith(CANCEL_ORDER, () => answer.promise)
    const { result } = renderHookWithProviders(() => useCancelOrder())

    let first!: Promise<CancelOrderOutcome>
    let second!: Promise<CancelOrderOutcome>
    act(() => {
      first = result.current.cancel(7)
      second = result.current.cancel(7)
    })
    await expect(second).resolves.toEqual({ kind: 'notSent' })

    await advance(0)
    answer.resolve(canceledOrderAnswer(CANCELED))
    await advance(0)

    expect(cancelRequests()).toHaveLength(1)
    await expect(first).resolves.toMatchObject({ kind: 'succeeded' })
  })

  it('한 주문을 다시 보내는 동안 다른 주문의 취소는 보내지 않는다', async () => {
    answerWith(CANCEL_ORDER, disconnect, canceledOrderAnswer(CANCELED))
    const { result } = renderHookWithProviders(() => useCancelOrder())

    const first = press(result, 7)
    await advance(0)
    expect(result.current.isSending).toBe(true)
    await expect(press(result, 8)).resolves.toEqual({ kind: 'notSent' })

    await advance(3_000)
    expect(canceledIds()).toEqual([7, 7])
    await expect(first).resolves.toMatchObject({ kind: 'succeeded' })
  })

  it.each([
    ['성공', () => answerCancel()],
    ['거절', () => rejectCancel('ORDER_NOT_CANCELLABLE')],
    ['결과를 모름', () => loseCancel()],
  ])('%s으로 끝나면 보낸 회원의 주문만 새로 부르게 한다', async (_, arrange) => {
    arrange()
    const { result, queryClient } = renderHookWithProviders(() => useCancelOrder())
    const keys = invalidatedKeys(queryClient)

    press(result)
    await advance(9_000)

    expect(keys()).toEqual([ordersQueryKey(BUYER)])
  })

  it.each([
    ['다른 회원으로 바뀌면', () => signIn(OTHER_BUYER)],
    ['로그아웃하면', () => signOut()],
  ])('보내는 동안 %s 앞 회원이 보낸 취소라고 건네고 앞 회원의 주문을 새로 부르게 한다', async (_, change) => {
    const answer = deferred<Answer>()
    answerWith(CANCEL_ORDER, () => answer.promise)
    const { result, queryClient } = renderHookWithProviders(() => useCancelOrder())
    const keys = invalidatedKeys(queryClient)

    const outcome = press(result)
    await advance(0)
    act(change)
    answer.resolve(canceledOrderAnswer(CANCELED))
    await advance(0)

    await expect(outcome).resolves.toEqual({ kind: 'succeeded', result: CANCELED, bySignedInMember: false })
    expect(cancelRequests()).toHaveLength(1)
    expect(keys()).toEqual([ordersQueryKey(BUYER)])
  })

  it.each([
    ['다른 회원으로 바뀌면', () => signIn(OTHER_BUYER)],
    ['로그아웃하면', () => signOut()],
  ])('다시 보내기를 기다리는 동안 %s 바뀐 회원의 요청으로 보내지 않는다', async (_, change) => {
    loseCancel()
    const { result } = renderHookWithProviders(() => useCancelOrder())
    const outcome = press(result)
    await advance(0)

    act(change)
    await advance(60_000)

    expect(cancelRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual({ kind: 'unknown', bySignedInMember: false })
  })

  it('오프라인이어도 미루지 않고 바로 보내며, 실패하면 네트워크에 연결되기를 기다리지 않고 결과를 모른다고 건넨다', async () => {
    onlineManager.setOnline(false)
    loseCancel()
    const { result } = renderHookWithProviders(() => useCancelOrder())

    const outcome = press(result)
    await advance(0)
    expect(cancelRequests()).toHaveLength(1)
    await advance(9_000)
    await expect(outcome).resolves.toEqual(UNKNOWN)

    act(() => onlineManager.setOnline(true))
    await advance(60_000)
    expect(cancelRequests()).toHaveLength(4)
  })

  it('다시 보내기를 기다리던 화면이 사라지면 남은 재시도를 보내지 않고 결과를 모른다고 건넨다', async () => {
    loseCancel()
    const { result, unmount } = renderHookWithProviders(() => useCancelOrder())
    const outcome = press(result)
    await advance(0)
    expect(cancelRequests()).toHaveLength(1)

    unmount()
    await advance(60_000)

    expect(cancelRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it('재발급을 기다리는 동안 화면이 사라지면 재발급이 끝나도 보내지 않고 결과를 모른다고 건넨다', async () => {
    const release = holdReissue()
    expireToken()
    const { result, unmount } = renderHookWithProviders(() => useCancelOrder())
    const outcome = press(result)
    await advance(0)
    expect(reissues()).toHaveLength(1)

    unmount()
    await release()
    await advance(60_000)

    expect(cancelRequests()).toHaveLength(0)
    await expect(outcome).resolves.toEqual(UNKNOWN)
    expect(recordNames()).toHaveLength(1)
  })

  describe('누른 지 1분', () => {
    it('재발급을 기다리는 동안 1분이 지나면 재발급이 끝나도 보내지 않고 결과를 모른다고 건네며, 다시 누르면 같은 키로 보낸다', async () => {
      const release = holdReissue()
      answerWith(CANCEL_ORDER, orderErrorAnswer('UNAUTHORIZED'))
      answerCancel()
      const { result } = renderHookWithProviders(() => useCancelOrder())
      const outcome = press(result)
      await advance(60_000)
      expect(reissues()).toHaveLength(1)

      await release()

      await expect(outcome).resolves.toEqual(UNKNOWN)
      await advance(60_000)
      expect(cancelRequests()).toHaveLength(1)
      expect(recordNames()).toEqual([`orderCancelKey:7:${cancelKeys()[0]}`])

      press(result)
      await advance(0)

      expectSameKeys(2)
    })

    it('재발급이 1분 안에 끝나면 같은 키로 다시 보낸다', async () => {
      const release = holdReissue()
      answerWith(CANCEL_ORDER, orderErrorAnswer('UNAUTHORIZED'))
      answerCancel()
      const { result } = renderHookWithProviders(() => useCancelOrder())
      const outcome = press(result)
      await advance(59_999)

      await release()

      await expect(outcome).resolves.toMatchObject({ kind: 'succeeded' })
      expectSameKeys(2)
    })

    /** 취소의 답을 잃은 뒤 탭이 가려지고, 누른 지 `ms`가 지나 돌아온다. */
    const returnAfter = async (ms: number) => {
      answerWith(CANCEL_ORDER, disconnect)
      answerCancel()
      const { result } = renderHookWithProviders(() => useCancelOrder())
      const outcome = press(result)
      await advance(0)
      act(() => focusManager.setFocused(false))
      await advance(ms)
      expect(cancelRequests()).toHaveLength(1)
      expect(result.current.isSending).toBe(true)

      act(() => focusManager.setFocused(true))
      await advance(0)
      return { result, outcome }
    }

    it('다시 보내기를 기다리는 동안 탭이 가려졌다가 1분이 지나 돌아오면 보내지 않고 결과를 모른다고 건네며, 다시 누르면 같은 키로 보낸다', async () => {
      const { result, outcome } = await returnAfter(60_000)

      await expect(outcome).resolves.toEqual(UNKNOWN)
      expect(result.current.isSending).toBe(false)
      await advance(60_000)
      expect(cancelRequests()).toHaveLength(1)
      expect(recordNames()).toEqual([`orderCancelKey:7:${cancelKeys()[0]}`])

      const second = press(result)
      await advance(0)

      await expect(second).resolves.toMatchObject({ kind: 'succeeded' })
      expectSameKeys(2)
    })

    it('다시 보내기를 기다리는 동안 탭이 가려졌다가 1분 안에 돌아오면 같은 키로 이어서 보낸다', async () => {
      const { outcome } = await returnAfter(59_999)

      await expect(outcome).resolves.toMatchObject({ kind: 'succeeded' })
      expectSameKeys(2)
    })
  })

  describe('취소 멱등 키 기록', () => {
    const denied = () => {
      throw new DOMException('denied', 'SecurityError')
    }

    afterEach(() => {
      vi.restoreAllMocks()
      localStorage.clear()
    })

    it('보내기 전에 주문 번호와 보낼 키만 기록한다', async () => {
      let recordedAtSend: string[] = []
      handleWith(CANCEL_ORDER, async () => {
        recordedAtSend = recordNames()
        return canceledOrderAnswer(CANCELED)
      })
      const { result } = renderHookWithProviders(() => useCancelOrder())

      press(result)
      await advance(0)

      expect(recordedAtSend).toEqual([`orderCancelKey:7:${cancelKeys()[0]}`])
    })

    it.each([
      ['성공 응답', () => answerCancel()],
      ['거절', () => rejectCancel('ORDER_NOT_CANCELLABLE')],
      ['운영자 환불의 거절', () => rejectCancel('REFUND_NOT_FOUND')],
    ])('%s을 받으면 보낸 키의 기록만 지우고 다른 키와 다른 주문의 기록은 남긴다', async (_, arrange) => {
      arrange()
      const { result } = renderHookWithProviders(() => useCancelOrder())

      press(result)
      useCancelKeyStore.getState().saveKey(7, 'other-tab-key')
      useCancelKeyStore.getState().saveKey(8, 'other-order-key')
      await advance(0)

      expect(cancelRequests()).toHaveLength(1)
      expect(recordNames()).toEqual(['orderCancelKey:7:other-tab-key', 'orderCancelKey:8:other-order-key'])
    })

    it.each([
      ['로그인 필요 응답', () => rejectCancel('UNAUTHORIZED')],
      ['INTERNAL_ERROR', () => rejectCancel('INTERNAL_ERROR')],
      ['응답 없음', () => loseCancel()],
      ['계약에 없는 code', () => rejectCancel('SOMETHING_NEW')],
      ['모양이 어긋난 응답', () => answerCancel({ ...CANCELED, status: 'REFUNDED' })],
    ])('%s이면 기록을 남겨 새로고침한 뒤에도 같은 키로 보낸다', async (_, arrange) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      alwaysAnswer(REISSUE, loginAnswer(BUYER))
      arrange()
      const first = renderHookWithProviders(() => useCancelOrder())
      press(first.result)
      await advance(9_000)
      const sentBefore = cancelKeys().length
      expect(recordNames()).toEqual([`orderCancelKey:7:${cancelKeys()[0]}`])
      first.unmount()

      answerCancel()
      const reloaded = renderHookWithProviders(() => useCancelOrder())
      press(reloaded.result)
      await advance(0)

      expectSameKeys(sentBefore + 1)
      expect(recordNames()).toEqual([])
    })

    it.each<[string, Answer]>([
      ['성공 응답', canceledOrderAnswer(CANCELED)],
      ['거절', orderErrorAnswer('ORDER_NOT_CANCELLABLE')],
    ])('화면이 사라진 뒤 온 %s도 기록을 지운다', async (_, late) => {
      const answer = deferred<Answer>()
      answerWith(CANCEL_ORDER, () => answer.promise)
      const { result, unmount } = renderHookWithProviders(() => useCancelOrder())
      press(result)
      await advance(0)
      expect(recordNames()).toHaveLength(1)

      unmount()
      answer.resolve(late)
      await advance(0)

      expect(recordNames()).toEqual([])
    })

    it('기록을 읽거나 쓰거나 지울 수 없어도 취소를 보내고, 결과를 모르면 떠 있는 페이지가 같은 키를 다시 쓴다', async () => {
      useCancelKeyStore.getState().saveKey(7, 'unreadable-key')
      const read = vi.spyOn(Storage.prototype, 'key').mockImplementation(denied)
      const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied)
      const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(denied)
      loseCancel()
      const { result } = renderHookWithProviders(() => useCancelOrder())

      const first = press(result)
      await advance(9_000)
      await expect(first).resolves.toMatchObject({ kind: 'unknown' })
      expect(cancelKeys()[0]).toMatch(UUID)

      answerCancel()
      const second = press(result)
      await advance(0)

      await expect(second).resolves.toMatchObject({ kind: 'succeeded' })
      expectSameKeys(5)
      for (const access of [read, write, remove]) expect(access).toHaveBeenCalled()
    })

    it('모양이 어긋난 기록이 있으면 새 키로 보낸다', async () => {
      localStorage.setItem(`orderCancelKey:7:${'k'.repeat(65)}`, '')
      answerCancel()
      const { result } = renderHookWithProviders(() => useCancelOrder())

      const outcome = press(result)
      await advance(0)

      await expect(outcome).resolves.toMatchObject({ kind: 'succeeded' })
      expect(cancelKeys()[0]).toMatch(UUID)
    })

    it.each([
      ['없어졌어도', () => {}],
      ['다른 탭의 키로 바뀌었어도', () => useCancelKeyStore.getState().saveKey(7, 'other-tab-key')],
    ])('결과를 모르는 사이 기록이 %s 떠 있는 페이지는 자기 키로 다시 보낸다', async (_, change) => {
      loseCancel()
      const { result } = renderHookWithProviders(() => useCancelOrder())
      press(result)
      await advance(9_000)
      localStorage.clear()
      act(() => signIn(BUYER))
      change()

      answerCancel()
      press(result)
      await advance(0)

      expectSameKeys(5)
    })
  })
})

describe('useCancelOrder와 취소를 처리하고 응답만 잃는 서버', () => {
  /** 한 번 답이 오지 않아 10초를 기다리고 3초 뒤 다시 보낼 때까지 */
  const UNTIL_RESENT = 13_000
  /** 네 번 모두 답이 오지 않아 끝날 때까지 */
  const UNTIL_UNKNOWN = 49_000

  const refundsOf = (orderId: number) =>
    findMockOrder(BUYER, orderId)?.attempts.flatMap((attempt) => attempt.refunds) ?? []

  /** 결제한 레더 첼시 부츠 1개, 139,000원의 주문을 만든다. */
  const addPaidBoots = () => addMockOrder(BUYER, { lines: [[8, 1]], attempts: [{ status: 'SUCCEEDED' }] })

  beforeEach(() => {
    resetMockOrders()
    resetMockProducts()
  })

  it('처음 취소의 응답만 잃으면 다시 보낸 취소가 처음 취소의 결과를 받고 환불이 한 번만 열린다', async () => {
    const { orderId } = addPaidBoots()
    loseCancelAnswers(1)
    const { result } = renderHookWithProviders(() => useCancelOrder())

    const outcome = press(result, orderId)
    await advance(UNTIL_RESENT)

    expect(cancelRequests()).toHaveLength(2)
    await expect(outcome).resolves.toMatchObject({
      kind: 'succeeded',
      result: { orderId, status: 'CANCELED', refundedAmount: 139000, remainingAmount: 0 },
    })
    expect(refundsOf(orderId)).toHaveLength(1)
  })

  it('재시도까지 응답을 잃어 결과를 모르면 다시 누른 취소가 처음 취소의 결과를 받고 환불이 한 번만 열린다', async () => {
    const { orderId } = addPaidBoots()
    loseCancelAnswers(4)
    const { result } = renderHookWithProviders(() => useCancelOrder())

    const first = press(result, orderId)
    await advance(UNTIL_UNKNOWN)
    expect(cancelRequests()).toHaveLength(4)
    await expect(first).resolves.toMatchObject({ kind: 'unknown' })

    const second = press(result, orderId)
    await advance(0)

    expect(cancelRequests()).toHaveLength(5)
    expect(new Set(cancelKeys()).size).toBe(1)
    await expect(second).resolves.toMatchObject({
      kind: 'succeeded',
      result: { orderId, status: 'CANCELED', refundedAmount: 139000 },
    })
    expect(refundsOf(orderId)).toHaveLength(1)
  })

  it('결과를 모른 채 새로고침한 뒤 다시 누르면 같은 키로 보내 처음 취소의 결과를 받고 환불이 한 번만 열린다', async () => {
    const { orderId } = addPaidBoots()
    loseCancelAnswers(4)
    const first = renderHookWithProviders(() => useCancelOrder())
    const lost = press(first.result, orderId)
    await advance(UNTIL_UNKNOWN)
    await expect(lost).resolves.toMatchObject({ kind: 'unknown' })
    first.unmount()

    const reloaded = renderHookWithProviders(() => useCancelOrder())
    const outcome = press(reloaded.result, orderId)
    await advance(0)

    expect(cancelRequests()).toHaveLength(5)
    expect(new Set(cancelKeys()).size).toBe(1)
    await expect(outcome).resolves.toMatchObject({
      kind: 'succeeded',
      result: { orderId, status: 'CANCELED', refundedAmount: 139000 },
    })
    expect(refundsOf(orderId)).toHaveLength(1)
  })

  it('응답을 기다리다 다른 화면으로 옮긴 뒤 돌아와 다시 누르면 같은 키로 보내 처음 취소의 결과를 받는다', async () => {
    const { orderId } = addPaidBoots()
    loseCancelAnswers(1)
    const first = renderHookWithProviders(() => useCancelOrder())
    press(first.result, orderId)
    await advance(0)
    first.unmount()
    await advance(UNTIL_UNKNOWN)
    expect(cancelRequests()).toHaveLength(1)

    const returned = renderHookWithProviders(() => useCancelOrder(), { queryClient: first.queryClient })
    const outcome = press(returned.result, orderId)
    await advance(0)

    expect(cancelRequests()).toHaveLength(2)
    expect(new Set(cancelKeys()).size).toBe(1)
    await expect(outcome).resolves.toMatchObject({ kind: 'succeeded', result: { orderId, refundedAmount: 139000 } })
    expect(refundsOf(orderId)).toHaveLength(1)
  })

  it('한 탭이 응답을 기다리는 동안 다른 탭에서 취소하면 같은 키로 보내고 두 탭이 같은 환불 금액을 받는다', async () => {
    const { orderId } = addPaidBoots()
    loseCancelAnswers(1)
    const tabA = renderHookWithProviders(() => useCancelOrder())
    const tabB = renderHookWithProviders(() => useCancelOrder())

    const outcomeA = press(tabA.result, orderId)
    await advance(0)
    expect(tabA.result.current.isSending).toBe(true)
    const outcomeB = press(tabB.result, orderId)
    await advance(UNTIL_RESENT)

    expect(cancelRequests()).toHaveLength(3)
    expect(new Set(cancelKeys()).size).toBe(1)
    await expect(outcomeA).resolves.toMatchObject({ kind: 'succeeded', result: { refundedAmount: 139000 } })
    await expect(outcomeB).resolves.toMatchObject({ kind: 'succeeded', result: { refundedAmount: 139000 } })
    expect(refundsOf(orderId)).toHaveLength(1)
  })

  it('두 탭이 다른 키로 처음 보내 한쪽이 거부돼도 응답을 잃은 쪽은 새로고침한 뒤 자기 키로 처음 취소의 결과를 받는다', async () => {
    const { orderId } = addPaidBoots()
    loseCancelAnswers(1)
    const tabA = renderHookWithProviders(() => useCancelOrder())
    const tabB = renderHookWithProviders(() => useCancelOrder())

    press(tabA.result, orderId)
    await advance(0)
    const keyA = cancelKeys()[0] as string
    tabA.unmount()
    // 두 탭이 거의 동시에 눌러 서로의 기록을 못 본 상황이다.
    useCancelKeyStore.getState().clearKey(orderId, keyA)
    const outcomeB = press(tabB.result, orderId)
    useCancelKeyStore.getState().saveKey(orderId, keyA)
    await advance(0)

    const keyB = cancelKeys()[1]
    expect(keyB).not.toBe(keyA)
    await expect(outcomeB).resolves.toMatchObject({ kind: 'rejected', code: 'ORDER_NOT_CANCELLABLE' })
    expect(recordNames()).toEqual([`orderCancelKey:${orderId}:${keyA}`])

    const reloadedA = renderHookWithProviders(() => useCancelOrder())
    const outcomeA = press(reloadedA.result, orderId)
    await advance(0)

    expect(cancelKeys()).toEqual([keyA, keyB, keyA])
    await expect(outcomeA).resolves.toMatchObject({ kind: 'succeeded', result: { orderId, refundedAmount: 139000 } })
    expect(refundsOf(orderId)).toHaveLength(1)
  })
})
