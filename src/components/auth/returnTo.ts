import { matchPath, useLocation, type Location } from 'react-router-dom'

export const LOGIN_PATH = '/login'
export const SIGNUP_PATH = '/signup'

const PRODUCT_LIST_PATH = '/'

/** 로그인한 뒤 돌아갈 화면이다. */
export interface ReturnTo {
  pathname: string
  search: string
  hash: string
  /** 그 화면의 방문 기록의 state */
  state: unknown
  /** 그 화면을 보던 회원. 있으면 같은 회원만 돌아간다 */
  memberId?: number
}

/** 로그인·가입 화면의 방문 기록의 state다. */
export interface AuthScreenState {
  returnTo?: ReturnTo
  /** 회원은 생겼지만 로그인되지 않은 가입의 이메일. 로그인 화면이 열리자마자 지운다 */
  signedUpEmail?: string
}

type Screen = Pick<Location, 'pathname' | 'search' | 'hash' | 'state'>

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const isAuthScreen = (pathname: string) =>
  [LOGIN_PATH, SIGNUP_PATH].some((path) => matchPath(path, pathname) !== null)

/** `//`로 시작하는 주소는 다른 사이트다. */
const isAppPathname = (value: unknown): value is string =>
  typeof value === 'string' && /^\/(?![/\\])[^?#]*$/.test(value)
const isSearch = (value: unknown): value is string => typeof value === 'string' && /^(\?[^#]*)?$/.test(value)
const isHash = (value: unknown): value is string => typeof value === 'string' && /^(#.*)?$/.test(value)
const isMemberId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

/** 쓸 수 없는 값이면 `undefined`다. */
const readReturnTo = (authScreenState: unknown): ReturnTo | undefined => {
  if (!isRecord(authScreenState) || !isRecord(authScreenState.returnTo)) return undefined
  const { pathname, search, hash, state, memberId } = authScreenState.returnTo
  if (!isAppPathname(pathname) || isAuthScreen(pathname) || !isSearch(search) || !isHash(hash)) return undefined
  if (memberId === undefined) return { pathname, search, hash, state }
  return isMemberId(memberId) ? { pathname, search, hash, state, memberId } : undefined
}

/**
 * `screen`에서 로그인·가입 화면으로 갈 때 싣는 state다. `memberId`는 그 화면을 보던 회원이 있었을 때만 준다.
 * `screen`이 로그인·가입 화면이면 받은 돌아갈 화면을 그대로 넘긴다.
 */
export const authScreenStateFrom = (screen: Screen, memberId?: number): AuthScreenState => {
  const { pathname, search, hash, state } = screen
  if (isAuthScreen(pathname)) {
    const returnTo = readReturnTo(state)
    return returnTo ? { returnTo } : {}
  }
  return { returnTo: { pathname, search, hash, state, ...(memberId !== undefined && { memberId }) } }
}

/** 지금 화면에서 로그인·가입 화면으로 갈 때 싣는 state다. */
export const useAuthScreenState = (): AuthScreenState => authScreenStateFrom(useLocation())

/** 로그인한 회원이 로그인·가입 화면에서 옮겨 갈 곳이다. */
export const destinationOf = (authScreenState: unknown, memberId: number) => {
  const returnTo = readReturnTo(authScreenState)
  if (!returnTo || (returnTo.memberId !== undefined && returnTo.memberId !== memberId)) {
    return { to: PRODUCT_LIST_PATH, state: null }
  }
  const { pathname, search, hash, state } = returnTo
  return { to: { pathname, search, hash }, state }
}

export const signedUpEmailOf = (authScreenState: unknown): string | undefined =>
  isRecord(authScreenState) && typeof authScreenState.signedUpEmail === 'string'
    ? authScreenState.signedUpEmail
    : undefined
