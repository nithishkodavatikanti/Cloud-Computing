import { Link, useParams } from 'react-router-dom'
import { CheckCircleIcon } from '../components/icons.jsx'
import { getOrderById } from '../services/orderService.js'
import { useAsync } from '../hooks/useAsync.js'
import { formatPrice } from '../utils/format.js'
import { paymentLabel } from '../utils/payment.js'

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' })

export default function OrderConfirmationPage() {
  const { orderId } = useParams()
  const { data: order, loading, error } = useAsync(() => getOrderById(orderId), [orderId])

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6" aria-live="polite">
        <p className="text-slate-600">Loading your order…</p>
      </div>
    )
  }

  if (error) {
    const notFound = error.status === 404
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
        <h1 className="text-2xl font-bold text-slate-900">{notFound ? 'Order not found' : 'Something went wrong'}</h1>
        <p className="mt-2 text-slate-600">
          {notFound ? 'We could not find an order with this number.' : 'Your order could not be loaded. Please try again later.'}
        </p>
        <Link to="/" className="mt-6 inline-block rounded-lg bg-brand-600 px-5 py-2.5 font-semibold text-white hover:bg-brand-700">
          Back to home
        </Link>
      </div>
    )
  }

  const address = order.shippingAddress

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="text-center">
        <CheckCircleIcon className="mx-auto h-16 w-16 text-emerald-600" />
        <h1 className="mt-4 text-3xl font-bold text-slate-900">Thank you for your order!</h1>
        <p className="mt-2 text-slate-600">Your order has been placed.</p>
      </div>

      <dl className="mt-8 grid gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-slate-600">Order number</dt>
          <dd className="font-bold text-slate-900">{order.id}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-600">Status</dt>
          <dd className="font-bold text-slate-900">{order.status}</dd>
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

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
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

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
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

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to="/products" className="inline-flex h-12 items-center rounded-lg bg-brand-600 px-6 font-semibold text-white hover:bg-brand-700">
          Continue shopping
        </Link>
        <Link
          to="/account/orders"
          className="inline-flex h-12 items-center rounded-lg border border-slate-300 bg-white px-6 font-semibold text-slate-800 hover:bg-slate-50"
        >
          View my orders
        </Link>
      </div>
    </div>
  )
}