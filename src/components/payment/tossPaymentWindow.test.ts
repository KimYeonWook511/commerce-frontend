import { ANONYMOUS, clearTossPayments, loadTossPayments, type TossPaymentsSDK } from '@tosspayments/tosspayments-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasTossClientKey, openTossPaymentWindow, type PaymentWindowRequest } from './tossPaymentWindow'
import { orderNameOf } from './usePaymentStarter'

vi.mock('@tosspayments/tosspayments-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tosspayments/tosspayments-sdk')>()),
  loadTossPayments: vi.fn(),
  clearTossPayments: vi.fn(),
}))

const SECRET_MESSAGE = '4242-buyer-card'

const REQUEST: PaymentWindowRequest = {
  paymentNumber: 'pay_1',
  amount: 15000,
  orderName: '생수 외 1건',
  successUrl: 'https://shop.test/orders/7/payments/pay_1',
  failUrl: 'https://shop.test/orders/7/payment',
}

const sdkError = (code: string) => Object.assign(new Error(SECRET_MESSAGE), { code })

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** SDK를 부른 차례 */
let calls: string[]

function fakeWindow(name: string) {
  const handlers: Record<string, () => Promise<void>> = {}
  return {
    on: vi.fn((event: string, handler: () => Promise<void>) => {
      handlers[event] = handler
    }),
    destroy: vi.fn(async () => {
      calls.push(`${name} 없앰`)
    }),
    emit: (event: 'paymentRequest' | 'cancel') => handlers[event](),
  }
}

type FakeWindow = ReturnType<typeof fakeWindow>

const widgetsOf = vi.fn()
const setAmount = vi.fn()
const renderPaymentWindow = vi.fn()
const requestPayment = vi.fn()

/** 밀린 Promise를 모두 처리한다. */
const flush = () => vi.advanceTimersByTimeAsync(0)

function open(request = REQUEST) {
  const listener = { onOpened: vi.fn(), onClosed: vi.fn() }
  return { ...listener, close: openTossPaymentWindow(request, listener) }
}

async function openWith(paymentWindow: FakeWindow, request = REQUEST) {
  renderPaymentWindow.mockResolvedValueOnce(paymentWindow)
  const opened = open(request)
  await flush()
  expect(opened.onOpened).toHaveBeenCalledOnce()
  return opened
}

let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  calls = []
  const sdk = { widgets: widgetsOf }
  vi.mocked(loadTossPayments).mockImplementation(async () => {
    calls.push('loadTossPayments')
    return sdk as unknown as TossPaymentsSDK
  })
  widgetsOf.mockImplementation(() => {
    calls.push('widgets')
    return { setAmount, renderPaymentWindow, requestPayment }
  })
  setAmount.mockImplementation(async () => {
    calls.push('setAmount')
  })
  renderPaymentWindow.mockImplementation(async () => {
    calls.push('renderPaymentWindow')
    return fakeWindow('결제창')
  })
  requestPayment.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('클라이언트 키', () => {
  it('키가 있으면 결제창을 열 수 있다고 알린다', () => {
    expect(hasTossClientKey()).toBe(true)
  })

  it('키가 비어 있으면 결제창을 열 수 없다고 알린다', () => {
    vi.stubEnv('VITE_TOSSPAYMENTS_CLIENT_KEY', '')

    expect(hasTossClientKey()).toBe(false)
  })
})

describe('결제창에 보일 상품 이름', () => {
  it('상품이 하나면 그 이름, 여럿이면 첫 상품과 나머지 건수다', () => {
    expect(orderNameOf(['생수'])).toBe('생수')
    expect(orderNameOf(['생수', '라면', '김'])).toBe('생수 외 2건')
  })

  it('100자까지는 그대로 두고, 넘으면 건수를 붙인 뒤에도 100자로 줄인다', () => {
    expect(orderNameOf(['가'.repeat(100)])).toBe('가'.repeat(100))
    expect(orderNameOf(['가'.repeat(101)])).toBe('가'.repeat(100))
    expect(orderNameOf(['가'.repeat(98), '라면'])).toBe(`${'가'.repeat(98)} 외`)
  })

  it.each(['😀', '👨‍👩‍👧', '🇰🇷'])('여러 칸을 차지하는 글자(%s)를 중간에서 자르지 않는다', (emoji) => {
    expect(orderNameOf([`${'가'.repeat(99)}${emoji}`])).toBe('가'.repeat(99))
    const fits = `${'가'.repeat(100 - emoji.length)}${emoji}`
    expect(orderNameOf([`${fits}나`])).toBe(fits)
  })
})

describe('결제창을 연다', () => {
  it('키, 비회원 값, 결제 금액, 상품 이름만 정해진 차례로 넘긴다', async () => {
    const { onOpened, onClosed } = open()
    await flush()

    expect(calls).toEqual(['loadTossPayments', 'widgets', 'setAmount', 'renderPaymentWindow'])
    expect(vi.mocked(loadTossPayments).mock.calls).toEqual([['test_gck_dummy']])
    expect(widgetsOf.mock.calls).toEqual([[{ customerKey: ANONYMOUS }]])
    expect(setAmount.mock.calls).toEqual([[{ currency: 'KRW', value: 15000 }]])
    expect(renderPaymentWindow.mock.calls).toEqual([
      [{ orderName: '생수 외 1건', variantKey: { paymentMethod: 'DEFAULT', agreement: 'AGREEMENT' } }],
    ])
    expect(onOpened).toHaveBeenCalledOnce()
    expect(onClosed).not.toHaveBeenCalled()
    expect(requestPayment).not.toHaveBeenCalled()
  })

  it('구매자가 결제를 누르면 결제 번호, 같은 상품 이름, 돌아올 주소만 넘긴다', async () => {
    const paymentWindow = fakeWindow('결제창')
    const orderName = orderNameOf(['가'.repeat(120), '라면'])
    await openWith(paymentWindow, { ...REQUEST, orderName })

    await paymentWindow.emit('paymentRequest')

    expect(requestPayment.mock.calls).toEqual([
      [{ orderId: 'pay_1', orderName, successUrl: REQUEST.successUrl, failUrl: REQUEST.failUrl }],
    ])
    expect(orderName.length).toBeLessThanOrEqual(100)
    expect(renderPaymentWindow.mock.calls[0][0].orderName).toBe(orderName)
  })

  it('열린 뒤에는 10초가 지나도 닫히지 않는다', async () => {
    const paymentWindow = fakeWindow('결제창')
    const { onClosed } = await openWith(paymentWindow)

    await vi.advanceTimersByTimeAsync(60_000)

    expect(onClosed).not.toHaveBeenCalled()
    expect(paymentWindow.destroy).not.toHaveBeenCalled()
  })
})

describe('결제창을 열지 못한다', () => {
  it.each([
    ['SDK를 불러오지 못하면', () => vi.mocked(loadTossPayments).mockRejectedValueOnce(sdkError('LOAD_ERROR'))],
    ['결제 금액을 정하지 못하면', () => setAmount.mockRejectedValueOnce(sdkError('LOAD_ERROR'))],
    ['결제창을 그리지 못하면', () => renderPaymentWindow.mockRejectedValueOnce(sdkError('LOAD_ERROR'))],
  ])('%s 알리고, 다시 열면 SDK를 새로 불러온다', async (_, failOnce) => {
    failOnce()
    const failed = open()
    await flush()

    expect(failed.onClosed.mock.calls).toEqual([[{ reason: 'OPEN_FAILED' }]])
    expect(failed.onOpened).not.toHaveBeenCalled()
    expect(clearTossPayments).toHaveBeenCalledOnce()
    expect(consoleError.mock.calls).toEqual([['결제창 오류: LOAD_ERROR']])

    const retried = open()
    await flush()

    expect(loadTossPayments).toHaveBeenCalledTimes(2)
    expect(retried.onOpened).toHaveBeenCalledOnce()
  })

  it('SDK가 10초 안에 오지 않으면 알리고, 늦게 와도 결제창을 그리지 않는다', async () => {
    const loading = deferred<TossPaymentsSDK>()
    vi.mocked(loadTossPayments).mockReturnValueOnce(loading.promise)
    const { onOpened, onClosed } = open()

    await vi.advanceTimersByTimeAsync(9_999)
    expect(onClosed).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(onClosed.mock.calls).toEqual([[{ reason: 'OPEN_FAILED' }]])
    expect(clearTossPayments).toHaveBeenCalledOnce()

    loading.resolve({ widgets: widgetsOf } as unknown as TossPaymentsSDK)
    await flush()
    expect(renderPaymentWindow).not.toHaveBeenCalled()
    expect(onOpened).not.toHaveBeenCalled()
    expect(onClosed).toHaveBeenCalledOnce()
  })

  it('10초를 넘겨 늦게 열린 결제창은 없애고, 그사이 다시 연 결제창은 그대로 둔다', async () => {
    const rendering = deferred<FakeWindow>()
    renderPaymentWindow.mockReturnValueOnce(rendering.promise)
    const late = open()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(late.onClosed.mock.calls).toEqual([[{ reason: 'OPEN_FAILED' }]])

    const nextWindow = fakeWindow('다음 결제창')
    const next = await openWith(nextWindow)
    const lateWindow = fakeWindow('늦은 결제창')
    rendering.resolve(lateWindow)
    await flush()

    expect(lateWindow.destroy).toHaveBeenCalledOnce()
    expect(late.onOpened).not.toHaveBeenCalled()
    expect(late.onClosed).toHaveBeenCalledOnce()
    expect(nextWindow.destroy).not.toHaveBeenCalled()
    expect(next.onClosed).not.toHaveBeenCalled()
  })
})

describe('부르는 쪽이 닫는다', () => {
  it('떠 있는 결제창을 없애고 닫힘을 알리지 않는다', async () => {
    const paymentWindow = fakeWindow('결제창')
    const { close, onClosed } = await openWith(paymentWindow)

    close()
    close()
    await flush()

    expect(paymentWindow.destroy).toHaveBeenCalledOnce()
    expect(onClosed).not.toHaveBeenCalled()
  })

  it('결제창 위에 뜬 카드사 인증창도 없앤다', async () => {
    const { close, onClosed } = await openWith(fakeWindow('결제창'))
    const authWindow = document.createElement('div')
    authWindow.id = '__tosspayments_payment-gateway_dimmer__'
    document.body.append(authWindow)

    close()
    await flush()

    expect(authWindow.isConnected).toBe(false)
    expect(onClosed).not.toHaveBeenCalled()
  })

  it('결제 요청을 보낸 직후에 닫으면 늦게 뜬 인증창을 없애고, 다음 결제의 인증창은 둔다', async () => {
    const showAuthWindow = async () => {
      const authWindow = document.createElement('div')
      authWindow.id = '__tosspayments_payment-gateway_dimmer__'
      document.body.append(authWindow)
      await flush()
      return authWindow
    }
    requestPayment.mockReturnValue(new Promise(() => {}))
    const requestAndClose = async () => {
      const paymentWindow = fakeWindow('앞 결제창')
      const { close } = await openWith(paymentWindow)
      void paymentWindow.emit('paymentRequest')
      close()
      await flush()
    }

    await requestAndClose()
    expect((await showAuthWindow()).isConnected).toBe(false)

    await requestAndClose()
    const nextWindow = fakeWindow('다음 결제창')
    const { close } = await openWith(nextWindow)
    void nextWindow.emit('paymentRequest')
    const nextAuthWindow = await showAuthWindow()
    expect(nextAuthWindow.isConnected).toBe(true)

    close()
    expect(nextAuthWindow.isConnected).toBe(false)
  })

  it('SDK를 불러오는 중이었으면 결제창을 그리지 않는다', async () => {
    const { close, onOpened, onClosed } = open()

    close()
    await vi.advanceTimersByTimeAsync(10_000)

    expect(renderPaymentWindow).not.toHaveBeenCalled()
    expect(onOpened).not.toHaveBeenCalled()
    expect(onClosed).not.toHaveBeenCalled()
  })

  it('결제창을 그리는 중이었으면 늦게 뜬 결제창을 없앤다', async () => {
    const rendering = deferred<FakeWindow>()
    renderPaymentWindow.mockReturnValueOnce(rendering.promise)
    const { close, onOpened, onClosed } = open()
    await flush()

    close()
    const paymentWindow = fakeWindow('결제창')
    rendering.resolve(paymentWindow)
    await vi.advanceTimersByTimeAsync(10_000)

    expect(paymentWindow.destroy).toHaveBeenCalledOnce()
    expect(onOpened).not.toHaveBeenCalled()
    expect(onClosed).not.toHaveBeenCalled()
  })
})

describe('앞 결제창이 없어지기를 기다린다', () => {
  it('앞 결제창이 없어진 뒤에 새 결제창을 연다', async () => {
    const removing = deferred()
    const paymentWindow = fakeWindow('앞 결제창')
    paymentWindow.destroy.mockReturnValueOnce(removing.promise)
    const { close } = await openWith(paymentWindow)
    calls = []

    close()
    const next = open()
    await flush()
    expect(calls).toEqual([])

    removing.resolve()
    await flush()
    expect(calls).toEqual(['loadTossPayments', 'widgets', 'setAmount', 'renderPaymentWindow'])
    expect(next.onOpened).toHaveBeenCalledOnce()
  })

  it('여는 중에 닫은 결제창이 늦게 떠도 그것을 없앤 뒤에 새 결제창을 연다', async () => {
    const rendering = deferred<FakeWindow>()
    renderPaymentWindow.mockReturnValueOnce(rendering.promise)
    const { close } = open()
    await flush()
    close()
    calls = []

    const next = open()
    await flush()
    expect(calls).toEqual([])

    rendering.resolve(fakeWindow('앞 결제창'))
    await flush()
    expect(calls).toEqual(['앞 결제창 없앰', 'loadTossPayments', 'widgets', 'setAmount', 'renderPaymentWindow'])
    expect(next.onOpened).toHaveBeenCalledOnce()
  })

  it('앞 결제창이 10초 안에 없어지지 않으면 열지 못했다고 알리고, 다시 열면 기다리지 않는다', async () => {
    const paymentWindow = fakeWindow('앞 결제창')
    paymentWindow.destroy.mockReturnValueOnce(new Promise(() => {}))
    const { close } = await openWith(paymentWindow)
    close()

    const failed = open()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(failed.onClosed.mock.calls).toEqual([[{ reason: 'OPEN_FAILED' }]])

    const retried = open()
    await flush()
    expect(retried.onOpened).toHaveBeenCalledOnce()
  })

  it('앞 결제창을 없애다 오류가 나도 새 결제창을 연다', async () => {
    const paymentWindow = fakeWindow('앞 결제창')
    paymentWindow.destroy.mockRejectedValueOnce(sdkError('UNKNOWN_ERROR'))
    const { close } = await openWith(paymentWindow)
    close()

    const next = open()
    await flush()

    expect(next.onOpened).toHaveBeenCalledOnce()
    expect(consoleError.mock.calls).toEqual([['결제창 오류: UNKNOWN_ERROR']])
  })
})

describe('결제창에서 일어난 일', () => {
  it('구매자가 닫으면 그만뒀다고 알린다', async () => {
    const paymentWindow = fakeWindow('결제창')
    const { onClosed } = await openWith(paymentWindow)

    await paymentWindow.emit('cancel')

    expect(onClosed.mock.calls).toEqual([[{ reason: 'CANCELED' }]])
  })

  it.each([
    'NEED_AGREEMENT_WITH_REQUIRED_TERMS',
    'NEED_CARD_PAYMENT_DETAIL',
    'NOT_SELECTED_PAYMENT_METHOD',
    'INVALID_METHOD_TRANSACTION',
  ])('구매자가 고칠 수 있는 오류(%s)면 결제창을 두고, 다시 누르면 다시 요청한다', async (code) => {
    const paymentWindow = fakeWindow('결제창')
    const { onClosed } = await openWith(paymentWindow)
    requestPayment.mockRejectedValueOnce(sdkError(code))

    await paymentWindow.emit('paymentRequest')
    await flush()
    expect(paymentWindow.destroy).not.toHaveBeenCalled()
    expect(onClosed).not.toHaveBeenCalled()

    await paymentWindow.emit('paymentRequest')
    expect(requestPayment).toHaveBeenCalledTimes(2)
  })

  it.each(['USER_CANCEL', 'REJECT_CARD_COMPANY', 'PROVIDER_STATUS_UNHEALTHY'])(
    '그 밖의 오류(%s)면 결제창을 없애고 코드를 알린다',
    async (code) => {
      const paymentWindow = fakeWindow('결제창')
      const { onClosed } = await openWith(paymentWindow)
      requestPayment.mockRejectedValueOnce(sdkError(code))

      await paymentWindow.emit('paymentRequest')
      await flush()

      expect(paymentWindow.destroy).toHaveBeenCalledOnce()
      expect(onClosed.mock.calls).toEqual([[{ reason: 'REQUEST_FAILED', code }]])
    },
  )

  it('코드가 없는 오류도 실패로 알린다', async () => {
    const paymentWindow = fakeWindow('결제창')
    const { onClosed } = await openWith(paymentWindow)
    requestPayment.mockRejectedValueOnce(new Error(SECRET_MESSAGE))

    await paymentWindow.emit('paymentRequest')

    expect(onClosed.mock.calls).toEqual([[{ reason: 'REQUEST_FAILED', code: 'UNKNOWN' }]])
    expect(consoleError.mock.calls).toEqual([['결제창 오류: UNKNOWN']])
  })

  it('console에는 오류의 코드만 남기고 메시지는 남기지 않는다', async () => {
    const paymentWindow = fakeWindow('결제창')
    await openWith(paymentWindow)
    requestPayment.mockRejectedValueOnce(sdkError('REJECT_CARD_COMPANY'))

    await paymentWindow.emit('paymentRequest')

    const logged = consoleError.mock.calls.flat().map(String).join('\n')
    expect(logged).toContain('REJECT_CARD_COMPANY')
    expect(logged).not.toContain(SECRET_MESSAGE)
  })

  it('결제 요청이 끝나기 전에 또 누른 것은 무시한다', async () => {
    const paymentWindow = fakeWindow('결제창')
    await openWith(paymentWindow)
    requestPayment.mockReturnValueOnce(new Promise(() => {}))

    void paymentWindow.emit('paymentRequest')
    void paymentWindow.emit('paymentRequest')
    await flush()

    expect(requestPayment).toHaveBeenCalledOnce()
  })

  it('앞 결제창의 결제 요청이 끝나지 않았어도 새 결제창은 요청하고, 앞 요청의 늦은 오류에 닫히지 않는다', async () => {
    const pending = deferred()
    const oldWindow = fakeWindow('앞 결제창')
    const old = await openWith(oldWindow)
    requestPayment.mockReturnValueOnce(pending.promise)
    void oldWindow.emit('paymentRequest')
    old.close()

    const newWindow = fakeWindow('새 결제창')
    const next = await openWith(newWindow, { ...REQUEST, paymentNumber: 'pay_2' })
    void newWindow.emit('paymentRequest')
    await flush()
    expect(requestPayment).toHaveBeenCalledTimes(2)
    expect(requestPayment.mock.calls[1][0]).toMatchObject({ orderId: 'pay_2' })

    pending.reject(sdkError('PAYMENT_REQUEST_ABORTED'))
    await flush()
    expect(old.onClosed).not.toHaveBeenCalled()
    expect(next.onClosed).not.toHaveBeenCalled()
    expect(newWindow.destroy).not.toHaveBeenCalled()
  })

  it('없앤 결제창에서 늦게 온 이벤트는 무시한다', async () => {
    const paymentWindow = fakeWindow('결제창')
    const { close, onClosed } = await openWith(paymentWindow)
    close()

    await paymentWindow.emit('paymentRequest')
    await paymentWindow.emit('cancel')

    expect(requestPayment).not.toHaveBeenCalled()
    expect(onClosed).not.toHaveBeenCalled()
  })
})
