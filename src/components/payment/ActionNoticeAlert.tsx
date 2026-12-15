import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { type ActionNotice } from './usePaymentStarter'

/** 버튼 위에 보이는 안내와 갈 곳 링크다. `children`은 안내의 링크 옆에 더할 링크다. */
export default function ActionNoticeAlert({ notice, children }: { notice: ActionNotice; children?: ReactNode }) {
  return (
    <div role="alert" className="rounded-(--radius-md) bg-(--color-surface) p-4 text-sm">
      <p>{notice.message}</p>
      {(notice.link || children) && (
        <div className="mt-2 flex gap-4">
          {notice.link && (
            <Link to={notice.link.to} className="font-medium underline">
              {notice.link.label}
            </Link>
          )}
          {children}
        </div>
      )}
    </div>
  )
}
