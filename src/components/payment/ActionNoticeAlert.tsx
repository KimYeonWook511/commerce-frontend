import { Link } from 'react-router-dom'
import { type ActionNotice } from './usePaymentStarter'

/** 버튼 위에 보이는 안내와 갈 곳 링크다. */
export default function ActionNoticeAlert({ notice }: { notice: ActionNotice }) {
  return (
    <div role="alert" className="rounded-(--radius-md) bg-(--color-surface) p-4 text-sm">
      <p>{notice.message}</p>
      {notice.link && (
        <Link to={notice.link.to} className="mt-2 inline-block font-medium underline">
          {notice.link.label}
        </Link>
      )}
    </div>
  )
}
