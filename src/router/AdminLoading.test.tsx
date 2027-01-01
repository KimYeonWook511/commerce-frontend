import { act, screen } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN_PATHS = ['/admin/products', '/admin/products/new', '/admin/products/1', '/admin/refunds']
const LOAD_FAILED = '화면을 불러오지 못했습니다.'

/** 관리자 화면의 코드를 내려받기 시작한 횟수 */
let loads = 0

/** 내려받기에 `answer`가 끝나는 때와 결과로 답한다. */
const answerLoad = (answer: () => Promise<object>) => {
  vi.doMock('../pages/admin', () => {
    loads += 1
    return answer()
  })
}

/** 한 번 내려받은 코드는 라우터가 기억하므로, 페이지를 새로 연 것처럼 모듈을 새로 불러온다. */
const openPage = async () => {
  vi.resetModules()
  const server = await import('../test/authServer')
  server.installAuthServer()
  const [adminPages, app, member, cart, orders, products, adminProducts, adminStocks, adminRefunds] = await Promise.all([
    vi.importActual<object>('../pages/admin'),
    import('../test/app'),
    import('../test/member'),
    import('../test/cart'),
    import('../test/orders'),
    import('../test/products'),
    import('../test/adminProducts'),
    import('../test/adminStocks'),
    import('../test/adminRefunds'),
  ])
  products.resetProducts()
  products.answerProductList()
  products.answerProducts(1)
  cart.runCartServer()
  orders.answerOrderHistory()
  adminProducts.runAdminProductServer(adminProducts.adminProductOf(1))
  adminStocks.runAdminStockServer()
  adminRefunds.runAdminRefundServer()
  member.answerAsMember()
  return { adminPages, ...app, ...member, ...server }
}

type Page = Awaited<ReturnType<typeof openPage>>

let page: Page

const signInAsAdmin = () => page.signIn('admin@example.com', 'ROLE_ADMIN')
const signInAsBuyer = () => page.signIn('buyer@example.com')
const adminRequests = () => page.sentRequests().filter(({ url }) => url.includes('/admin/'))
const isLoading = () => screen.queryByRole('status', { name: '불러오는 중' }) !== null

beforeEach(async () => {
  loads = 0
  localStorage.clear()
  answerLoad(async () => page.adminPages)
  page = await openPage()
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.doUnmock('../pages/admin')
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('관리자 화면의 코드를 내려받지 않는다', () => {
  it.each(ADMIN_PATHS)('로그인하지 않고 %s를 열면 로그인 화면이 보이고 관리자 요청도 보내지 않는다', async (path) => {
    const app = await page.openApp(path)

    expect(page.screenOf(app).pathname).toBe('/login')
    expect(screen.getByRole('heading', { name: '로그인' })).toBeTruthy()
    expect(loads).toBe(0)
    expect(adminRequests()).toEqual([])
  })

  it.each(ADMIN_PATHS)('운영자가 아닌 회원이 %s를 열면 권한이 없다고 보이고 관리자 요청도 보내지 않는다', async (path) => {
    signInAsBuyer()
    await page.openApp(path)

    expect(screen.getByText('권한이 없습니다')).toBeTruthy()
    expect(loads).toBe(0)
    expect(adminRequests()).toEqual([])
  })

  it.each(['/', '/products/1', '/cart', '/orders'])('운영자가 구매자 화면 %s를 연다', async (path) => {
    signInAsAdmin()
    const app = await page.openApp(path)

    expect(page.screenOf(app).pathname).toBe(path)
    expect(screen.getByRole('link', { name: '상품 관리' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '환불 관리' })).toBeTruthy()
    expect(loads).toBe(0)
  })
})

describe('운영자가 관리자 주소를 연다', () => {
  beforeEach(signInAsAdmin)

  it.each([
    ['/admin/products', '상품 관리'],
    ['/admin/products/new', '상품 등록'],
    ['/admin/products/1', '상품 1'],
    ['/admin/refunds', '환불 관리'],
  ])('%s의 코드를 내려받아 화면을 보인다', async (path, heading) => {
    await page.openApp(path)

    expect(loads).toBe(1)
    expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
  })

  it('구매자 화면에서 상품 관리를 누르면 내려받는 동안 불러오는 중이 보이고, 다 받으면 목록이 보인다', async () => {
    let receive = () => {}
    const received = new Promise<void>((resolve) => {
      receive = resolve
    })
    answerLoad(async () => {
      await received
      return page.adminPages
    })
    const app = await page.openApp('/orders')
    await page.press(screen.getByRole('link', { name: '상품 관리' }))

    expect(page.screenOf(app).pathname).toBe('/admin/products')
    expect(isLoading()).toBe(true)
    expect(screen.getByRole('link', { name: '상품 관리' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '상품 관리' })).toBeNull()
    expect(adminRequests()).toEqual([])

    receive()
    await page.waitForAdminPages()
    expect(isLoading()).toBe(false)
    expect(screen.getByRole('heading', { name: '상품 관리' })).toBeTruthy()
    expect(screen.getByText('상품 1')).toBeTruthy()
  })

  it('한 번 내려받으면 다른 관리자 화면은 기다리지 않고 열린다', async () => {
    const { router } = await page.openApp('/admin/products')
    await act(() => router.navigate('/admin/products/new'))

    expect(screen.getByRole('heading', { name: '상품 등록' })).toBeTruthy()
    expect(loads).toBe(1)
  })
})

describe('관리자 화면에서 오류가 난다', () => {
  beforeEach(signInAsAdmin)

  it.each(ADMIN_PATHS)('%s의 코드를 내려받지 못하면 알리고, 새로고침을 눌러야 페이지를 다시 연다', async (path) => {
    answerLoad(async () => {
      throw new TypeError('Failed to fetch dynamically imported module')
    })
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    await page.openApp(path)

    expect(screen.getByText(LOAD_FAILED)).toBeTruthy()
    expect(isLoading()).toBe(false)
    expect(screen.queryByText('문제가 생겼습니다')).toBeNull()
    await page.advance(60_000)
    expect(loads).toBe(1)
    expect(reload).not.toHaveBeenCalled()

    await page.press(page.button('새로고침'))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('내려받은 화면을 그리다 난 오류는 오류 화면이 받는다', async () => {
    answerLoad(async () => ({
      ...page.adminPages,
      AdminProductsPage: () => {
        throw new TypeError('그리다 난 오류')
      },
    }))
    await page.openApp('/admin/products')

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(screen.queryByText(LOAD_FAILED)).toBeNull()
  })
})
