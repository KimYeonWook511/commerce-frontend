import { afterEach, beforeEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { installAuthServer, resetAuthServer } from './authServer'

installAuthServer()

// jsdom에는 창을 여닫는 함수가 없다. 브라우저처럼 `close` 이벤트는 닫은 뒤에 낸다.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return
  this.open = false
  queueMicrotask(() => this.dispatchEvent(new Event('close')))
}

beforeEach(() => {
  vi.stubEnv('VITE_TOSSPAYMENTS_CLIENT_KEY', 'test_gck_dummy')
})

afterEach(() => {
  cleanup()
  resetAuthServer()
})
