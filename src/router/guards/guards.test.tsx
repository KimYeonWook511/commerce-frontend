import { act, screen } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adminProductOf, runAdminProductServer } from '../../test/adminProducts'
import { advance, button, openApp, screenOf } from '../../test/app'
import { runCartServer } from '../../test/cart'
import { answerAsMember, memberIdOf, signIn, signOut } from '../../test/member'
import { answerOrderDetail, answerOrderHistory, historyDetailOf } from '../../test/orders'
import { answerProducts, resetProducts } from '../../test/products'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER = 'other@example.com'

const change = async (login: () => void) => {
  act(login)
  await advance(0)
}

beforeEach(() => {
  vi.useFakeTimers()
  resetProducts()
  runCartServer()
  signIn(BUYER)
  answerAsMember()
  answerOrderHistory()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('로그인이 끝남', () => {
  it.each(['/orders', '/admin/products'])('%s를 보고 있었으면 보던 회원과 돌아갈 화면을 싣고 로그인 화면으로 간다', async (pathname) => {
    const screenBefore = { pathname, search: '?page=2', hash: '#list', state: { scroll: 120 } }
    const app = await openApp(screenBefore)
    await change(signOut)

    expect(screenOf(app)).toMatchObject({
      pathname: '/login',
      state: { returnTo: { ...screenBefore, memberId: memberIdOf(BUYER) } },
    })
    expect(screen.getByRole('heading', { name: '로그인' })).toBeTruthy()
  })

  it('상품 화면이면 로그인하지 않은 상태로 그대로 보인다', async () => {
    answerProducts(1)
    const app = await openApp('/products/1')
    await change(signOut)

    expect(screenOf(app).pathname).toBe('/products/1')
    expect(button('주문하기')).toBeTruthy()
    expect(screen.getByRole('link', { name: '로그인' })).toBeTruthy()
  })
})

it.each(['/orders', '/admin/products'])('로그인하지 않고 %s를 열면 회원 번호 없이 돌아갈 화면만 싣는다', async (pathname) => {
  signOut()
  const app = await openApp(pathname)

  expect(screenOf(app)).toEqual({
    pathname: '/login',
    search: '',
    hash: '',
    state: { returnTo: { pathname, search: '', hash: '', state: null } },
  })
})

it('취소 응답으로 열린 취소 결과를 보는 동안 다른 회원으로 바뀌면 앞 회원의 환불 금액이 보이지 않는다', async () => {
  answerOrderDetail(historyDetailOf(3, { cancelRefund: { amount: 69000, status: 'SUCCEEDED' } }))
  const app = await openApp({
    pathname: '/orders/3/cancel-result',
    state: {
      visitId: '3f0c1c52-6f0e-4b0a-9d6e-0f5b1f1c2a34',
      result: { orderId: 3, status: 'CANCELED', refundStatus: 'SUCCEEDED', refundedAmount: 69000, remainingAmount: 0 },
    },
  })
  expect(screen.getByText('주문을 취소했습니다.')).toBeTruthy()
  expect(screen.getByText('69,000원')).toBeTruthy()

  act(() => signIn(OTHER))
  expect(screen.queryByText('69,000원')).toBeNull()
  await advance(0)
  expect(screenOf(app).pathname).toBe('/orders/3/cancel-result')
  expect(screen.getByText('주문을 찾을 수 없습니다.')).toBeTruthy()
  expect(screen.queryByText('69,000원')).toBeNull()
})

describe('관리자 화면', () => {
  it.each(['/admin/products', '/admin/stocks'])('일반 회원이 %s를 열면 권한이 없다고 보이고 홈으로 갈 수 있다', async (path) => {
    const app = await openApp(path)

    expect(screenOf(app).pathname).toBe(path)
    expect(screen.getByText('권한이 없습니다')).toBeTruthy()
    expect(screen.queryByText(/관리자/)).toBeNull()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
  })

  it('운영자에게는 관리자 화면을 보인다', async () => {
    signIn(BUYER, 'ROLE_ADMIN')
    runAdminProductServer(adminProductOf(1))
    const app = await openApp('/admin/products')

    expect(screenOf(app).pathname).toBe('/admin/products')
    expect(screen.getByRole('heading', { name: '상품 관리' })).toBeTruthy()
    expect(screen.queryByText('권한이 없습니다')).toBeNull()
  })
})
