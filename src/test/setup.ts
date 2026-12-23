import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { installAuthServer, resetAuthServer } from './authServer'

installAuthServer()

afterEach(() => {
  cleanup()
  resetAuthServer()
})
