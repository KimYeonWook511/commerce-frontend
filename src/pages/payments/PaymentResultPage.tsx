import { useParams } from 'react-router-dom'
import PageLayout from '../../components/layout/PageLayout'

export default function PaymentResultPage() {
  const { paymentNumber } = useParams<{ paymentNumber: string }>()

  return (
    <PageLayout>
      <div className="mx-auto max-w-xl">
        <h1 className="mb-6 text-xl font-bold">결제 결과</h1>
        <p className="text-sm text-(--color-muted)">결제 번호 {paymentNumber}</p>
      </div>
    </PageLayout>
  )
}
