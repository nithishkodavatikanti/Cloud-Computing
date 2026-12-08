import { Link } from 'react-router-dom'
import StatusBadge from '../../components/StatusBadge.jsx'
import { useAsync } from '../../hooks/useAsync.js'
import { getProducts } from '../../services/productService.js'
import { getAllOrders } from '../../services/orderService.js'
import { LOW_STOCK } from '../../utils/stock.js'
import { formatPrice } from '../../utils/format.js'

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' })

function Stat({ label, value, to }) {
  return (
    <Link
      to={to}
      className="rounded-2xl border border-slate-200 bg-white p-5 transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
    >
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-3xl font-bold text-slate-900">{value}</p>
    </Link>
  )
}

export default function AdminDashboardPage() {
  const { data, loading, error } = useAsync(async () => {
    const [products, orders] = await Promise.all([getProducts({ pageSize: 100 }), getAllOrders()])
    return { products, orders }
  }, [])

  if (loading) return <p className="text-slate-600" aria-live="polite">Loading dashboard...</p>
  if (error) {
    return <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">The dashboard could not be loaded.</p>
  }

  const { products, orders } = data
  const lowStock = products.items.filter((p) => p.stock <= LOW_STOCK).length
  const revenue = orders.filter((o) => o.status !== 'Cancelled').reduce((sum, o) => sum + o.total, 0)
  const open = orders.filter((o) => o.status === 'Processing').length
  const recent = orders.slice(0, 5)

  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Products" value={products.total} to="/admin/products" />
        <Stat label="Orders" value={orders.length} to="/admin/orders" />
        <Stat label="Orders to process" value={open} to="/admin/orders" />
        <Stat label="Low or no stock" value={lowStock} to="/admin/inventory" />
      </div>
      <p className="mt-4 text-sm text-slate-600">
        Revenue from orders that are not cancelled: <strong className="text-slate-900">{formatPrice(revenue)}</strong>
      </p>

      <section className="mt-8">
        <h2 className="text-xl font-bold text-slate-900">Recent orders</h2>
        {recent.length === 0 ? (
          <p className="mt-3 text-slate-600">No orders yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
            {recent.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <Link to={`/admin/orders/${order.id}`} className="font-semibold text-brand-700 hover:underline">
                    {order.id}
                  </Link>
                  <p className="text-sm text-slate-600">
                    {dateFormat.format(new Date(order.createdAt))} · {order.shippingAddress?.fullName}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  <StatusBadge status={order.status} />
                  <span className="font-bold text-slate-900">{formatPrice(order.total)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
