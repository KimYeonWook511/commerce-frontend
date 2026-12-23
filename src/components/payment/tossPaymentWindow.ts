import { ANONYMOUS, clearTossPayments, loadTossPayments, type TossPaymentsWidgets } from '@tosspayments/tosspayments-sdk'

type PaymentWindow = Awaited<ReturnType<TossPaymentsWidgets['renderPaymentWindow']>>

const OPEN_TIMEOUT_MS = 10_000

/** 구매자가 결제창 안에서 고쳐 다시 누를 수 있는 오류다. 결제창을 그대로 둔다. */
const FIXABLE_CODES: readonly string[] = [
  'NEED_AGREEMENT_WITH_REQUIRED_TERMS',
  'NEED_CARD_PAYMENT_DETAIL',
  'NOT_SELECTED_PAYMENT_METHOD',
  'INVALID_METHOD_TRANSACTION',
]

export interface PaymentWindowRequest {
  paymentNumber: string
  /** 결제 시작 응답의 결제 금액(원) */
  amount: number
  /** 결제창에 보일 상품 이름. 100자를 넘으면 안 된다 */
  orderName: string
  /** 인증에 성공하면 옮겨 갈 전체 주소 */
  successUrl: string
  /** 결제사가 실패로 돌려보낼 전체 주소 */
  failUrl: string
}

export type PaymentWindowClosed =
  /** 구매자가 결제창을 닫음 */
  | { reason: 'CANCELED' }
  /** 결제창을 열지 못함 */
  | { reason: 'OPEN_FAILED' }
  /** 결제 요청이 오류로 끝남 */
  | { reason: 'REQUEST_FAILED'; code: string }

export interface PaymentWindowListener {
  onOpened: () => void
  /** 부르는 쪽이 닫았을 때는 부르지 않는다 */
  onClosed: (closed: PaymentWindowClosed) => void
}

const clientKey = () => (import.meta.env.VITE_TOSSPAYMENTS_CLIENT_KEY as string | undefined) ?? ''

export const hasTossClientKey = () => clientKey() !== ''

/** SDK가 카드사·간편결제 인증창을 띄우는 요소. SDK 문서에 없는 이름이다. */
const AUTH_WINDOW_ID = '__tosspayments_payment-gateway_dimmer__'

/** 늦게 뜨는 앞 인증창을 그만 지켜본다. */
let stopWatchingAuthWindow = () => {}

/** 결제 요청을 보낸 직후에 닫으면 인증창이 그 뒤에 뜬다. 뜨는 대로 없앤다. */
function removeAuthWindowWhenAdded() {
  const observer = new MutationObserver(() => {
    const authWindow = document.getElementById(AUTH_WINDOW_ID)
    if (!authWindow) return
    authWindow.remove()
    observer.disconnect()
  })
  observer.observe(document.body, { childList: true })
  stopWatchingAuthWindow = () => observer.disconnect()
}

/** 없어지기를 기다려야 하는 앞 결제창들 */
const removals = new Set<Promise<void>>()

function trackRemoval(removal: Promise<void>) {
  removals.add(removal)
  void removal.finally(() => removals.delete(removal))
}

async function waitForRemovals() {
  while (removals.size > 0) await Promise.all(removals)
}

function codeOf(error: unknown): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null
  return typeof code === 'string' && code !== '' ? code : 'UNKNOWN'
}

/** SDK 오류의 메시지에는 결제 정보가 들어 있을 수 있어 `code`만 남긴다. */
const logCode = (error: unknown) => console.error(`결제창 오류: ${codeOf(error)}`)

async function destroy(paymentWindow: PaymentWindow) {
  try {
    await paymentWindow.destroy()
  } catch (error) {
    logCode(error)
  }
}

/**
 * 토스페이먼츠 결제창을 연다. 인증 결과는 `successUrl`·`failUrl`로 페이지가 옮겨 가며 받는다.
 * 돌려주는 함수를 부르면 언제든 결제창을 없앤다. 여는 중이었으면 늦게 뜬 것을 바로 없앤다.
 */
export function openTossPaymentWindow(request: PaymentWindowRequest, listener: PaymentWindowListener): () => void {
  const { paymentNumber, amount, orderName, successUrl, failUrl } = request
  let ended = false
  let requesting = false
  let rendering: Promise<PaymentWindow> | null = null

  const end = () => {
    ended = true
    clearTimeout(timer)
  }

  /** 결제창이 떴거나 나중에 뜨면 없앤다. */
  const removeWindow = async () => {
    const paymentWindow = await rendering?.catch(() => null)
    if (!paymentWindow) return
    const removal = destroy(paymentWindow)
    trackRemoval(removal)
    await removal
  }

  const failToOpen = () => {
    end()
    void removeWindow()
    // 멈춘 스크립트나 앞 결제창을 다음 시도가 또 기다리지 않게 한다.
    removals.clear()
    clearTossPayments()
    listener.onClosed({ reason: 'OPEN_FAILED' })
  }

  const close = () => {
    if (ended) return
    end()
    trackRemoval(removeWindow())
    // SDK의 `destroy`는 결제창만 없애고 그 위에 뜬 인증창은 남긴다.
    const authWindow = document.getElementById(AUTH_WINDOW_ID)
    if (authWindow) authWindow.remove()
    else if (requesting) removeAuthWindowWhenAdded()
  }

  const requestPayment = async (widgets: TossPaymentsWidgets) => {
    if (ended || requesting) return
    requesting = true
    // 이번 결제의 인증창을 앞 결제의 것으로 보고 없애지 않게 한다.
    stopWatchingAuthWindow()
    try {
      await widgets.requestPayment({ orderId: paymentNumber, orderName, successUrl, failUrl })
    } catch (error) {
      logCode(error)
      const code = codeOf(error)
      if (ended || FIXABLE_CODES.includes(code)) return
      requesting = false
      close()
      listener.onClosed({ reason: 'REQUEST_FAILED', code })
    } finally {
      requesting = false
    }
  }

  const open = async () => {
    await waitForRemovals()
    if (ended) return
    const tossPayments = await loadTossPayments(clientKey())
    if (ended) return
    const widgets = tossPayments.widgets({ customerKey: ANONYMOUS })
    await widgets.setAmount({ currency: 'KRW', value: amount })
    if (ended) return
    rendering = widgets.renderPaymentWindow({
      orderName,
      variantKey: { paymentMethod: 'DEFAULT', agreement: 'AGREEMENT' },
    })
    const paymentWindow = await rendering
    if (ended) return
    paymentWindow.on('paymentRequest', () => requestPayment(widgets))
    paymentWindow.on('cancel', async () => {
      if (ended) return
      end()
      listener.onClosed({ reason: 'CANCELED' })
    })
    clearTimeout(timer)
    listener.onOpened()
  }

  const timer = setTimeout(failToOpen, OPEN_TIMEOUT_MS)
  open().catch((error: unknown) => {
    logCode(error)
    if (!ended) failToOpen()
  })

  return close
}
