import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCancelKeyStore } from './cancelKeyStore'

const ORDER_ID = 1
const YEAR_MS = 365 * 24 * 60 * 60 * 1000

const store = () => useCancelKeyStore.getState()
const names = () => Object.keys(localStorage).sort()

const denied = () => {
  throw new DOMException('denied', 'SecurityError')
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
})

describe('기록', () => {
  it('저장한 키를 돌려주고, 기록이 없으면 null이다', () => {
    expect(store().getKey(ORDER_ID)).toBeNull()

    store().saveKey(ORDER_ID, 'key-a')

    expect(store().getKey(ORDER_ID)).toBe('key-a')
  })

  it('항목 이름에 주문 번호와 취소 멱등 키만 있고 값은 비어 있다', () => {
    localStorage.setItem('auth-user', 'buyer@example.com')

    store().saveKey(ORDER_ID, 'key-a')

    expect(names()).toEqual(['auth-user', 'orderCancelKey:1:key-a'])
    expect(localStorage.getItem('orderCancelKey:1:key-a')).toBe('')
  })

  it('같은 키를 다시 저장해도 항목은 하나다', () => {
    store().saveKey(ORDER_ID, 'key-a')
    store().saveKey(ORDER_ID, 'key-a')

    expect(names()).toEqual(['orderCancelKey:1:key-a'])
  })

  it('번호의 앞부분이 같은 다른 주문의 기록은 찾지 않는다', () => {
    store().saveKey(12, 'key-of-12')

    expect(store().getKey(1)).toBeNull()
    expect(store().getKey(2)).toBeNull()
    expect(store().getKey(12)).toBe('key-of-12')
  })

  it('그 키의 기록만 지우고 같은 주문의 다른 키와 다른 주문의 기록은 남긴다', () => {
    store().saveKey(ORDER_ID, 'key-a')
    store().saveKey(ORDER_ID, 'key-b')
    store().saveKey(12, 'key-a')

    store().clearKey(ORDER_ID, 'key-a')

    expect(names()).toEqual(['orderCancelKey:12:key-a', 'orderCancelKey:1:key-b'])
    expect(store().getKey(ORDER_ID)).toBe('key-b')
  })

  it('오래된 기록도 그대로 돌려준다', () => {
    vi.useFakeTimers()
    store().saveKey(ORDER_ID, 'key-a')

    vi.advanceTimersByTime(YEAR_MS)

    expect(store().getKey(ORDER_ID)).toBe('key-a')
    expect(names()).toEqual(['orderCancelKey:1:key-a'])
  })

  it('다른 탭이 쓰거나 지운 기록을 읽을 때마다 다시 본다', () => {
    localStorage.setItem('orderCancelKey:1:other-tab', '')
    expect(store().getKey(ORDER_ID)).toBe('other-tab')

    localStorage.removeItem('orderCancelKey:1:other-tab')
    expect(store().getKey(ORDER_ID)).toBeNull()
  })
})

describe('어긋난 기록과 저장소 실패', () => {
  it.each([
    ['키가 빈 기록', 'orderCancelKey:1:'],
    ['키가 64자를 넘는 기록', `orderCancelKey:1:${'k'.repeat(65)}`],
    ['키 자리가 없는 기록', 'orderCancelKey:1'],
  ])('%s은 없는 것으로 보고, 모양이 맞는 기록이 있으면 그것을 돌려준다', (_, name) => {
    localStorage.setItem(name, '')
    expect(store().getKey(ORDER_ID)).toBeNull()

    store().saveKey(ORDER_ID, 'key-a')
    expect(store().getKey(ORDER_ID)).toBe('key-a')
  })

  it('64자 키는 돌려준다', () => {
    store().saveKey(ORDER_ID, 'k'.repeat(64))

    expect(store().getKey(ORDER_ID)).toBe('k'.repeat(64))
  })

  it('읽지 못하면 기록이 있어도 null이다', () => {
    store().saveKey(ORDER_ID, 'key-a')
    const read = vi.spyOn(Storage.prototype, 'key').mockImplementation(denied)

    expect(store().getKey(ORDER_ID)).toBeNull()
    expect(read).toHaveBeenCalled()
  })

  it('쓰거나 지우지 못해도 오류를 던지지 않는다', () => {
    store().saveKey(ORDER_ID, 'key-a')
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied)
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(denied)

    expect(() => store().saveKey(ORDER_ID, 'key-b')).not.toThrow()
    expect(() => store().clearKey(ORDER_ID, 'key-a')).not.toThrow()

    expect(write).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledTimes(1)
    expect(store().getKey(ORDER_ID)).toBe('key-a')
  })
})
