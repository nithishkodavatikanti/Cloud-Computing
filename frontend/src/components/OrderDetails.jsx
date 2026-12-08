import StatusBadge from './StatusBadge.jsx'
import { formatPrice } from '../utils/format.js'
import { paymentLabel } from '../utils/payment.js'

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' })

// The full content of an order: numbers, items, totals and address.
// Used on the confirmation page and on the order details page.
export default function OrderDetails({ order }) {
  const address = order.shippingAddress

  return (
    <div className="space-y-6">
      <dl className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-slate-600">Order number</dt>
          <dd className="font-bold text-slate-900">{order.id}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-600">Status</dt>
          <dd className="mt-0.5">
            <StatusBadge status={order.status} />
          </dd>
        </div>
        <div>
          <dt className="text-sm text-slate-600">Placed on</dt>
          <dd className="font-medium text-slate-900">{dateFormat.format(new Date(order.createdAt))}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-600">Payment method</dt>
          <dd className="font-medium text-slate-900">{paymentLabel(order.paymentMethod)}</dd>
        </div>
      </dl>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-bold text-slate-900">Items</h2>
        <ul className="mt-3 divide-y divide-slate-200">
          {order.items.map((item) => (
            <li key={`${item.productId}-${item.name}`} className="flex items-center justify-between gap-4 py-3">
              <div>
                <p className="font-medium text-slate-900">{item.name}</p>
                <p className="text-sm text-slate-600">
                  {item.quantity} × {formatPrice(item.price)}
                </p>
              </div>
              <p className="font-semibold text-slate-900">{formatPrice(item.price * item.quantity)}</p>
            </li>
          ))}
        </ul>
        <dl className="mt-2 space-y-2 border-t border-slate-200 pt-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-600">Subtotal</dt>
            <dd className="font-medium text-slate-900">{formatPrice(order.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-600">Shipping</dt>
            <dd className="font-medium text-slate-900">{order.shipping === 0 ? 'Free' : formatPrice(order.shipping)}</dd>
          </div>
          <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-slate-900">
            <dt>Total</dt>
            <dd>{formatPrice(order.total)}</dd>
          </div>
        </dl>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-bold text-slate-900">Shipping address</h2>
        <address className="mt-3 not-italic leading-relaxed text-slate-700">
          {address.fullName}
          <br />
          {address.street}
          <br />
          {address.postalCode} {address.city}
          <br />
          {address.country}
          <br />
          {address.email}
        </address>
      </section>
    </div>
  )
}