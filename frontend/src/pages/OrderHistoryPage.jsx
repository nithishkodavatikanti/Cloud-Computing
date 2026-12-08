import { Link } from 'react-router-dom'
import StatusBadge from '../components/StatusBadge.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useAsync } from '../hooks/useAsync.js'
import { getOrders } from '../services/orderService.js'
import { formatPrice } from '../utils/format.js'

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' })

// A short description of what was ordered, e.g. "Water Bottle + 2 more"
function summarize(items) {
  const first = items[0]?.name || ''
  return items.length > 1 ? `${first} + ${items.length - 1} more` : first
}

export default function OrderHistoryPage() {
  const { user } = useAuth()
  const { data: orders, loading, error } = useAsync(() => getOrders({ userId: user.id }), [user.id])

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-bold text-slate-900">My orders</h1>

      {loading && (
        <div className="mt-6 space-y-4" aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-24 animate-pulse rounded-2xl bg-slate-200" />
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-6 rounded-lg bg-red-50 p-4 text-red-700">
          Your orders could not be loaded. Please try again later.
        </p>
      )}

      {orders && orders.length === 0 && (
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <h2 className="text-xl font-semibold text-slate-900">You have not placed any orders yet</h2>
          <p className="mt-2 text-slate-600">When you do, they will show up here.</p>
          <Link
            to="/products"
            className="mt-6 inline-flex h-12 items-center rounded-lg bg-brand-600 px-6 font-semibold text-white hover:bg-brand-700"
          >
            Start shopping
          </Link>
        </div>
      )}

      {orders && orders.length > 0 && (
        <ul className="mt-6 space-y-4">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                to={`/account/orders/${order.id}`}
                className="block rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-slate-900">{order.id}</p>
                    <p className="text-sm text-slate-600">Placed on {dateFormat.format(new Date(order.createdAt))}</p>
                  </div>
                  <StatusBadge status={order.status} />
                </div>
                <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                  <p className="text-sm text-slate-700">{summarize(order.items)}</p>
                  <p className="font-bold text-slate-900">{formatPrice(order.total)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}