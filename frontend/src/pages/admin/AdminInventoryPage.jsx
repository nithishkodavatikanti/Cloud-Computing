import { useState } from 'react'
import { useAsync } from '../../hooks/useAsync.js'
import { getProducts, restockProduct } from '../../services/productService.js'
import { LOW_STOCK } from '../../utils/stock.js'

function RestockRow({ product, onDone, onFail }) {
  const [amount, setAmount] = useState('10')
  const [busy, setBusy] = useState(false)
  const out = product.stock === 0

  const submit = async (event) => {
    event.preventDefault()
    const quantity = Number(amount)
    if (!Number.isInteger(quantity) || quantity <= 0) return onFail('Enter a whole number above 0 to restock.')
    setBusy(true)
    try {
      await restockProduct(product.id, quantity)
      onDone(`Added ${quantity} to "${product.name}".`)
    } catch {
      onFail(`"${product.name}" could not be restocked.`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <tr>
      <td className="px-4 py-3 font-medium text-slate-900">{product.name}</td>
      <td className="px-4 py-3 text-slate-700">{product.category}</td>
      <td className="px-4 py-3">
        <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${out ? 'bg-red-100 text-red-900' : product.stock <= LOW_STOCK ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>
          {out ? 'Out of stock' : product.stock <= LOW_STOCK ? 'Low stock' : 'In stock'}
        </span>
      </td>
      <td className="px-4 py-3 text-right font-medium text-slate-900">{product.stock}</td>
      <td className="px-4 py-3">
        <form onSubmit={submit} className="flex items-center justify-end gap-2">
          <label htmlFor={`restock-${product.id}`} className="sr-only">Units to add to {product.name}</label>
          <input
            id={`restock-${product.id}`}
            type="number"
            min="1"
            step="1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-10 w-20 rounded-lg border border-slate-300 px-2 text-sm"
          />
          <button type="submit" disabled={busy} className="h-10 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
            {busy ? 'Adding...' : 'Restock'}
          </button>
        </form>
      </td>
    </tr>
  )
}

export default function AdminInventoryPage() {
  const [version, setVersion] = useState(0)
  const [onlyLow, setOnlyLow] = useState(true)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const { data, loading, error } = useAsync(() => getProducts({ pageSize: 100 }), [version])

  const rows = (data?.items || [])
    .filter((p) => !onlyLow || p.stock <= LOW_STOCK)
    .sort((a, b) => a.stock - b.stock)

  return (
    <div>
      <label className="flex items-center gap-3 text-slate-800">
        <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} className="h-5 w-5" />
        Only show products with {LOW_STOCK} or fewer in stock
      </label>

      {message && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-emerald-800">{message}</p>}
      {failure && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">{failure}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">The inventory could not be loaded.</p>}
      {loading && !data && <p className="mt-6 text-slate-600" aria-live="polite">Loading inventory...</p>}

      {data && (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <caption className="sr-only">Inventory</caption>
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Product</th>
                <th scope="col" className="px-4 py-3 font-semibold">Category</th>
                <th scope="col" className="px-4 py-3 font-semibold">Level</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">In stock</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Add stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-600">Nothing needs restocking.</td></tr>
              )}
              {rows.map((product) => (
                <RestockRow
                  key={product.id}
                  product={product}
                  onDone={(text) => { setFailure(''); setMessage(text); setVersion((v) => v + 1) }}
                  onFail={(text) => { setMessage(''); setFailure(text) }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
