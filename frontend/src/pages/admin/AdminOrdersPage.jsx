import { useState } from 'react'
import { Link } from 'react-router-dom'
import StatusBadge from '../../components/StatusBadge.jsx'
import { useAsync } from '../../hooks/useAsync.js'
import { getAllOrders, updateOrderStatus } from '../../services/orderService.js'
import { fieldClass } from '../../utils/formStyles.js'
import { formatPrice } from '../../utils/format.js'
import { ORDER_STATUSES } from '../../utils/orderStatus.js'

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' })

export default function AdminOrdersPage() {
  const [version, setVersion] = useState(0)
  const [filter, setFilter] = useState('')
  const [busyId, setBusyId] = useState('')
  const [failure, setFailure] = useState('')
  const { data: orders, loading, error } = useAsync(() => getAllOrders(), [version])

  const handleStatus = async (order, status) => {
    if (status === order.status) return
    setBusyId(order.id)
    setFailure('')
    try {
      await updateOrderStatus(order.id, status)
      setVersion((v) => v + 1)
    } catch {
      setFailure(`The status of ${order.id} could not be changed.`)
    } finally {
      setBusyId('')
    }
  }

  const shown = (orders || []).filter((o) => !filter || o.status === filter)

  return (
    <div>
      <div className="w-full sm:max-w-xs">
        <label htmlFor="order-filter" className="mb-1.5 block text-sm font-medium text-slate-800">Show orders</label>
        <select id="order-filter" value={filter} onChange={(e) => setFilter(e.target.value)} className={fieldClass(false)}>
          <option value="">All statuses</option>
          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {failure && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">{failure}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">The orders could not be loaded.</p>}
      {loading && !orders && <p className="mt-6 text-slate-600" aria-live="polite">Loading orders...</p>}

      {orders && (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <caption className="sr-only">Orders</caption>
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Order</th>
                <th scope="col" className="px-4 py-3 font-semibold">Date</th>
                <th scope="col" className="px-4 py-3 font-semibold">Customer</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Total</th>
                <th scope="col" className="px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {shown.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-600">No orders found.</td></tr>
              )}
              {shown.map((order) => (
                <tr key={order.id}>
                  <td className="px-4 py-3">
                    <Link to={`/admin/orders/${order.id}`} className="font-semibold text-brand-700 hover:underline">{order.id}</Link>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{dateFormat.format(new Date(order.createdAt))}</td>
                  <td className="px-4 py-3 text-slate-700">{order.shippingAddress?.fullName}</td>
                  <td className="px-4 py-3 text-right font-medium text-slate-900">{formatPrice(order.total)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <StatusBadge status={order.status} />
                      <select
                        aria-label={`Change status of ${order.id}`}
                        value={order.status}
                        disabled={busyId === order.id}
                        onChange={(e) => handleStatus(order, e.target.value)}
                        className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm"
                      >
                        {ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
