import { useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { type CartRejectionCode } from '../../api/cart'
import { useAddCartItem, type CartChangeResponse } from '../../hooks/useCart'
import { useAuthStore } from '../../store/authStore'
import { LOGIN_PATH, authScreenStateFrom } from '../auth/returnTo'
import { type ActionNotice } from '../payment/usePaymentStarter'
import { CART_PATH } from './paths'

const CART_LINK = { label: '장바구니 보기', to: CART_PATH }

const ADDED_NOTICE: ActionNotice = { message: '장바구니에 담았습니다.', link: CART_LINK }

const REJECTION_NOTICES: Record<CartRejectionCode<'add'>, ActionNotice> = {
  INVALID_REQUEST: { message: '요청이 잘못됐습니다.' },
  CART_QUANTITY_OUT_OF_RANGE: { message: '한 상품은 1개에서 99개까지 담을 수 있습니다.' },
  CART_PRODUCT_NOT_FOR_SALE: { message: '판매하지 않는 상품이라 담을 수 없습니다.' },
  CART_PRODUCT_SOLD_OUT: { message: '품절된 상품이라 담을 수 없습니다.' },
  CART_FULL: { message: '장바구니가 가득 찼습니다. 서로 다른 상품은 20개까지 담을 수 있습니다.', link: CART_LINK },
}

const UNKNOWN_MESSAGE = '담았는지 확인하지 못했습니다. 장바구니를 확인해 주세요.'

interface Progress {
  /** 이 진행과 결과의 회원과 상품 */
  owner: string
  isSending: boolean
  notice: ActionNotice | null
}

const idle = (owner: string): Progress => ({ owner, isSending: false, notice: null })

/**
 * 상품 상세의 담기를 보내고 결과를 알린다. 답을 기다리는 동안 상품을 다시 불러오지 못해 버튼이 내려가도
 * 결과를 놓치지 않도록 버튼이 아니라 페이지에서 쓴다.
 */
export function useCartAddition(productId: number) {
  const navigate = useNavigate()
  const location = useLocation()
  const member = useAuthStore((state) => state.user)
  const email = member?.email ?? null
  const addCartItem = useAddCartItem()

  const owner = `${email}/${productId}`
  const [progress, setProgress] = useState(() => idle(owner))
  /** 결과를 알릴 담기. 회원이나 상품이 바뀌거나 화면을 떠나면 비운다 */
  const attemptRef = useRef<symbol | null>(null)
  /** 떠 있는 상품 상세. 회원이 바뀌어도 그대로고, 상품이 바뀌거나 화면을 떠나면 달라진다 */
  const screenRef = useRef<symbol | null>(null)

  useLayoutEffect(
    () => () => {
      attemptRef.current = null
    },
    [email, productId],
  )

  useLayoutEffect(() => {
    screenRef.current = Symbol()
    return () => {
      screenRef.current = null
    }
  }, [productId])

  if (progress.owner !== owner) setProgress(idle(owner))

  const showResponse = (response: Exclude<CartChangeResponse<'add'>, { kind: 'loginEnded' }>) => {
    switch (response.kind) {
      case 'succeeded':
        setProgress({ ...idle(owner), notice: ADDED_NOTICE })
        return
      case 'rejected':
        setProgress({ ...idle(owner), notice: REJECTION_NOTICES[response.code] })
        return
      case 'unknown':
        void navigate(CART_PATH)
        // 방문 기록에 실으면 장바구니를 새로고침할 때마다 다시 보인다.
        toast.warning(UNKNOWN_MESSAGE)
    }
  }

  const add = async (quantity: number) => {
    if (member === null) {
      void navigate(LOGIN_PATH, { state: authScreenStateFrom(location) })
      return
    }
    // 버튼이 막히기 전의 두 번째 누름이 앞 담기의 결과를 지우지 않게 한다.
    if (attemptRef.current) return
    const attempt = Symbol()
    attemptRef.current = attempt
    const isCurrent = () => attemptRef.current === attempt
    const pressedScreen = screenRef.current
    setProgress({ ...idle(owner), isSending: true })

    const { outcome, refetchedQuantity } = await addCartItem({ productId, quantity }, (response) => {
      if (response.kind !== 'loginEnded') {
        if (isCurrent()) showResponse(response)
        return
      }
      // 로그인이 끝나면 회원이 바뀌어 이 담기는 이미 `isCurrent`가 아니다.
      if (screenRef.current !== pressedScreen || useAuthStore.getState().user !== null) return
      void navigate(LOGIN_PATH, { state: authScreenStateFrom(location, member.memberId) })
    })

    if (!isCurrent()) return
    attemptRef.current = null
    if (outcome.kind === 'notSent') {
      setProgress(idle(owner))
    } else if (
      outcome.kind === 'rejected' &&
      outcome.code === 'CART_QUANTITY_OUT_OF_RANGE' &&
      refetchedQuantity !== undefined
    ) {
      const { message } = REJECTION_NOTICES[outcome.code]
      setProgress({ ...idle(owner), notice: { message: `${message} 지금 장바구니에 ${refetchedQuantity}개 있습니다.` } })
    }
  }

  return { isSending: progress.isSending, notice: progress.notice, add }
}
