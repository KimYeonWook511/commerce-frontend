import { create } from 'zustand'

const MAX_KEY_LENGTH = 64

/** 정보는 항목 이름에 모두 담는다. 여러 키를 한 항목에 모으면 두 탭이 함께 고칠 때 한쪽의 키가 사라진다. */
const prefixOf = (orderId: number) => `orderCancelKey:${orderId}:`

const isCancelKey = (key: string) => key.length >= 1 && key.length <= MAX_KEY_LENGTH

interface CancelKeyState {
  /** 그 주문의 기록에서 먼저 찾은 키. 기록이 없거나 모양이 어긋나거나 읽지 못하면 `null`이다. */
  getKey: (orderId: number) => string | null
  /** 쓰지 못해도 오류를 던지지 않는다. */
  saveKey: (orderId: number, key: string) => void
  /** 그 키의 기록만 지운다. 지우지 못해도 오류를 던지지 않는다. */
  clearKey: (orderId: number, key: string) => void
}

/**
 * 결과를 모르는 취소의 취소 멱등 키 기록. 취소 멱등 키는 만료되지 않아 시간이 지나도 지우지 않는다.
 * 다른 탭이 바꾼 기록을 놓치지 않도록 store 메모리가 아니라 매번 localStorage를 읽는다.
 */
export const useCancelKeyStore = create<CancelKeyState>()(() => ({
  getKey: (orderId) => {
    const prefix = prefixOf(orderId)
    try {
      for (let index = 0; index < localStorage.length; index += 1) {
        const name = localStorage.key(index)
        if (!name?.startsWith(prefix)) continue
        const key = name.slice(prefix.length)
        if (isCancelKey(key)) return key
      }
    } catch {
      return null
    }
    return null
  },

  saveKey: (orderId, key) => {
    try {
      localStorage.setItem(`${prefixOf(orderId)}${key}`, '')
    } catch {
      // 저장이 막힌 브라우저에서도 취소는 보낸다.
    }
  },

  clearKey: (orderId, key) => {
    try {
      localStorage.removeItem(`${prefixOf(orderId)}${key}`)
    } catch {
      // 남은 기록은 다음 취소의 응답을 받을 때 다시 지운다.
    }
  },
}))
