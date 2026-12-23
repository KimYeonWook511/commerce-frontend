import { afterEach, beforeEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { installAuthServer, resetAuthServer } from './authServer'

installAuthServer()

beforeEach(() => {
  vi.stubEnv('VITE_TOSSPAYMENTS_CLIENT_KEY', 'test_gck_dummy')
})

afterEach(() => {
  cleanup()
  resetAuthServer()
})
