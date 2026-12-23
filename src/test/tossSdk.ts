import { act, screen } from '@testing-library/react'
import type { TossPaymentsSDK } from '@tosspayments/tosspayments-sdk'
import { vi } from 'vitest'
import { useAuthStore } from '../store/authStore'

interface WindowRequest {
  orderId: string
  orderName: string
  successUrl: string
  failUrl: string
}

type WindowEvent = 'paymentRequest' | 'cancel'

/** 떠 있는 결제창에서 난 일을 웹에 알리는 함수 */
let handlers: Partial<Record<WindowEvent, () => Promise<void>>> = {}

export const loadTossPayments = vi.fn<(clientKey: string) => Promise<TossPaymentsSDK>>()
export const clearTossPayments = vi.fn()
export const widgets = vi.fn()
export const setAmount = vi.fn<(amount: { currency: string; value: number }) => Promise<void>>()
export const renderPaymentWindow = vi.fn<(params: { orderName: string; variantKey: unknown }) => Promise<unknown>>()
export const requestPayment = vi.fn<(params: WindowRequest) => Promise<void>>()

/** `vi.mock('@tosspayments/tosspayments-sdk')`이 돌려줄 것이다. `ANONYMOUS`는 실제 값을 쓴다. */
export const fakeTossSdk = { loadTossPayments, clearTossPayments }

const paidAmount = () => setAmount.mock.lastCall![0].value

/** 결제창을 화면에 띄운다. 이름은 '결제창'이고 상품 이름과 결제 금액이 보인다. */
export const showWindow = async ({ orderName }: { orderName: string }) => {
  const element = document.createElement('div')
  element.setAttribute('role', 'dialog')
  element.setAttribute('aria-label', '결제창')
  for (const text of [orderName, `${paidAmount().toLocaleString()}원`]) {
    element.append(Object.assign(document.createElement('p'), { textContent: text }))
  }
  document.body.append(element)
  handlers = {}
  return {
    on: (event: WindowEvent, handler: () => Promise<void>) => {
      handlers[event] = handler
    },
    destroy: async () => element.remove(),
  }
}

export const checkouts = () => screen.queryAllByRole('dialog', { name: '결제창' })
export const checkout = () => screen.queryByRole('dialog', { name: '결제창' })

/** 테스트마다 먼저 부른다. 결제를 요청하면 페이지가 결제사로 넘어가므로 답이 오지 않는다. */
export const resetTossSdk = () => {
  checkouts().forEach((element) => element.remove())
  handlers = {}
  loadTossPayments.mockReset().mockImplementation(async () => ({ widgets }) as unknown as TossPaymentsSDK)
  clearTossPayments.mockReset()
  widgets.mockReset().mockImplementation(() => ({ setAmount, renderPaymentWindow, requestPayment }))
  setAmount.mockReset().mockResolvedValue()
  renderPaymentWindow.mockReset().mockImplementation(showWindow)
  requestPayment.mockReset().mockImplementation(() => new Promise(() => {}))
}

const emit = (event: WindowEvent) =>
  act(async () => {
    void handlers[event]!()
    await vi.advanceTimersByTimeAsync(0)
  })

/** 결제수단을 고르기 전에 결제창을 닫는다. */
export const closeCheckout = async () => {
  checkout()!.remove()
  await emit('cancel')
}

/** 결제수단을 고르고 결제창의 결제하기를 누른다. 웹이 결제창에 넘긴 값을 돌려준다. */
export const requestInCheckout = async () => {
  await emit('paymentRequest')
  return requestPayment.mock.lastCall![0]
}

/** 페이지가 넘어가지 않은 채 결제 요청이 `code` 오류로 끝난다. */
export const failInCheckout = async (code: string) => {
  requestPayment.mockRejectedValueOnce(Object.assign(new Error('결제사의 문구'), { code }))
  await requestInCheckout()
}

const withParams = (url: string, params: Record<string, string>) => {
  const { origin, pathname, searchParams } = new URL(url)
  if (origin !== window.location.origin) throw new Error('이 앱의 주소가 아닙니다')
  for (const [name, value] of Object.entries(params)) searchParams.set(name, value)
  return `${pathname}?${searchParams}`
}

/** 결제창에서 인증을 마쳤을 때 결제사가 페이지를 옮길 주소다. */
export const authenticateInCheckout = async (paymentKey: string) => {
  const { orderId, successUrl } = await requestInCheckout()
  return withParams(successUrl, { paymentType: 'NORMAL', orderId, paymentKey, amount: String(paidAmount()) })
}

/** 결제수단을 고른 뒤 결제사가 실패로 돌려보낼 때 페이지를 옮길 주소다. */
export const rejectInCheckout = async (code: string, message: string) => {
  const { orderId, failUrl } = await requestInCheckout()
  return withParams(failUrl, { code, message, orderId })
}

/**
 * 페이지가 결제사로 넘어가 이 앱이 사라진다. React의 정리 코드는 돌지 않으므로 그 코드가 바꾼 저장소를 되돌리고,
 * 메모리에만 있던 access token을 잊는다.
 */
export const leavePage = async ({ unmount }: { unmount: () => void }) => {
  const stored = Object.entries({ ...localStorage })
  unmount()
  await vi.advanceTimersByTimeAsync(0)
  localStorage.clear()
  for (const [key, value] of stored) localStorage.setItem(key, value)
  useAuthStore.setState({ accessToken: null, accessTokenExpiresAt: null })
}
