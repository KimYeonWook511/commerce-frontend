import { type InProgressOrder } from '../../api/orders'

export default function OrderSummary({ order }: { order: InProgressOrder }) {
  return (
    <section className="rounded-(--radius-lg) border border-(--color-border) p-5">
      <p className="mb-3 text-sm text-(--color-muted)">주문 번호 {order.orderId}</p>
      <ul className="flex flex-col gap-2">
        {order.items.map((item) => (
          <li key={item.productId} className="flex justify-between gap-4 text-sm">
            <span>
              {item.productName} <span className="text-(--color-muted)">× {item.quantity}</span>
            </span>
            <span>{(item.unitPrice * item.quantity).toLocaleString()}원</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-between border-t border-(--color-border) pt-3 font-semibold">
        <span>주문 금액</span>
        <span>{order.totalPrice.toLocaleString()}원</span>
      </div>
    </section>
  )
}
