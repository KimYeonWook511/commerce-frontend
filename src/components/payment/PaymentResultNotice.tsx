import { Link } from 'react-router-dom'
import ReorderLink from '../order/ReorderLink'
import { type OrderSheetState } from '../order/orderSheet'
import Button from '../ui/Button'

/** 결제 결과 화면이 보이는 상태. 구매자에게는 이 상태들만 보인다. */
export type PaymentResultView =
  | { kind: 'confirming' }
  | { kind: 'pgUnavailable' }
  | { kind: 'notProcessed' }
  | { kind: 'unconfirmed' }
  | { kind: 'succeeded' }
  | { kind: 'pending' }
  | { kind: 'failed'; failureReason?: string }
  | { kind: 'rejected'; refundAmount: number }
  | { kind: 'closed' }
  | { kind: 'ready' }
  | { kind: 'notFound' }
  | { kind: 'notPayable' }
  | { kind: 'invalid' }
  | { kind: 'loadFailed' }

const ORDERS_LINK = { label: '주문 내역', to: '/orders' }
const PRODUCTS_LINK = { label: '상품 목록', to: '/' }

interface NoticeContent {
  title: string
  details: string[]
  links: { label: string; to: string }[]
  /** 다시 보내기를 둘 수 있는 상태 */
  resendable?: boolean
}

const FAILED_WITHOUT_REASON = '결제에 실패했습니다. 다시 결제해 주세요.'

function contentOf(view: PaymentResultView): NoticeContent {
  switch (view.kind) {
    case 'confirming':
      return { title: '결제 결과를 확인하고 있습니다.', details: [], links: [ORDERS_LINK] }
    case 'pgUnavailable':
      return {
        title: '결제사 장애로 결제하지 못했습니다.',
        details: ['이 요청으로는 결제되지 않았고 돈이 빠지지 않았습니다. 다시 보내거나 다시 결제해 주세요.'],
        links: [ORDERS_LINK],
        resendable: true,
      }
    case 'notProcessed':
      return {
        title: '결제 요청이 처리되지 않았습니다.',
        details: ['로그인이 끊겨 이 요청으로는 결제되지 않았습니다. 다시 보내거나 다시 결제해 주세요.'],
        links: [ORDERS_LINK],
        resendable: true,
      }
    case 'unconfirmed':
      return {
        title: '결제 결과를 아직 확인하지 못했습니다.',
        details: ['확인되면 이 화면이 바뀝니다. 다시 보내거나 다시 결제할 수도 있습니다.'],
        links: [ORDERS_LINK],
        resendable: true,
      }
    case 'succeeded':
      return { title: '주문이 완료되었습니다.', details: [], links: [ORDERS_LINK, PRODUCTS_LINK] }
    case 'pending':
      return {
        title: '결제 결과를 확인하고 있습니다.',
        details: ['확인이 끝나면 이 화면이 바뀝니다.'],
        links: [ORDERS_LINK],
      }
    case 'failed':
      return view.failureReason
        ? { title: '결제에 실패했습니다.', details: [view.failureReason], links: [ORDERS_LINK] }
        : { title: FAILED_WITHOUT_REASON, details: [], links: [ORDERS_LINK] }
    case 'rejected':
      return {
        title: '결제가 성립하지 않았습니다.',
        details: [`돌려드릴 금액 ${view.refundAmount.toLocaleString()}원`],
        links: [ORDERS_LINK],
      }
    case 'closed':
      return { title: '이 결제는 끝났습니다.', details: [], links: [ORDERS_LINK] }
    case 'ready':
      return { title: '결제 대기 중입니다.', details: [], links: [ORDERS_LINK] }
    case 'notFound':
      return { title: '결제를 찾을 수 없습니다.', details: [], links: [ORDERS_LINK] }
    case 'notPayable':
      return { title: '이 주문은 더 결제할 수 없습니다. 상품을 다시 주문해 주세요.', details: [], links: [PRODUCTS_LINK] }
    case 'invalid':
      return { title: '요청을 처리할 수 없습니다.', details: [], links: [ORDERS_LINK] }
    case 'loadFailed':
      return { title: '결제 결과를 불러오지 못했습니다.', details: [], links: [ORDERS_LINK] }
  }
}

interface PaymentResultNoticeProps {
  view: PaymentResultView
  /** 다시 보내기에 쓸 결제 키가 없으면 생략한다 */
  onResend?: () => void
  /** 기록을 바꾸지도 지우지도 못해 다시 보내기를 보내지 못했다 */
  resendFailed: boolean
  /** 결제할 수 없는 주문일 때 다시 주문할 상품. 들고 있지 않으면 `null`이다 */
  reorder: OrderSheetState | null
}

export default function PaymentResultNotice({ view, onResend, resendFailed, reorder }: PaymentResultNoticeProps) {
  const { title, details, links, resendable } = contentOf(view)
  const shownReorder = view.kind === 'notPayable' ? reorder : null

  return (
    <section className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--color-border) p-5">
      <p role="status" className="font-semibold">
        {title}
      </p>
      {details.map((detail) => (
        <p key={detail} className="text-sm text-(--color-muted)">
          {detail}
        </p>
      ))}
      {resendable && onResend && (
        <>
          {resendFailed && (
            <p role="alert" className="text-sm">
              지금은 결제 결과를 확인할 수 없습니다. 잠시 뒤 다시 눌러 주세요.
            </p>
          )}
          <Button variant="secondary" onClick={onResend}>
            다시 보내기
          </Button>
        </>
      )}
      {(links.length > 0 || shownReorder) && (
        <div className="flex gap-4 text-sm">
          {shownReorder && <ReorderLink reorder={shownReorder} />}
          {links.map((link) => (
            <Link key={link.to} to={link.to} className="font-medium underline">
              {link.label}
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
