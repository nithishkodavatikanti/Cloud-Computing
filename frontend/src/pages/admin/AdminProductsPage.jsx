import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAsync } from '../../hooks/useAsync.js'
import { deleteProduct, getProducts } from '../../services/productService.js'
import { fieldClass } from '../../utils/formStyles.js'
import { formatPrice } from '../../utils/format.js'
import { LOW_STOCK } from '../../utils/stock.js'

export default function AdminProductsPage() {
  const [version, setVersion] = useState(0) // change it to reload the list
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const { data, loading, error } = useAsync(() => getProducts({ pageSize: 100, sort: 'name-asc' }), [version])

  const handleDelete = async (product) => {
    if (!window.confirm(`Delete "${product.name}"? This cannot be undone.`)) return
    setMessage('')
    setFailure('')
    try {
      await deleteProduct(product.id)
      setMessage(`"${product.name}" was deleted.`)
      setVersion((v) => v + 1)
    } catch {
      setFailure('The product could not be deleted. Please try again.')
    }
  }

  const term = search.trim().toLowerCase()
  const items = (data?.items || []).filter((p) => !term || `${p.name} ${p.category}`.toLowerCase().includes(term))

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full sm:max-w-xs">
          <label htmlFor="admin-product-search" className="mb-1.5 block text-sm font-medium text-slate-800">
            Search products
          </label>
          <input
            id="admin-product-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name or category"
            className={fieldClass(false)}
          />
        </div>
        <Link
          to="/admin/products/new"
          className="inline-flex h-12 items-center rounded-lg bg-brand-600 px-6 font-semibold text-white hover:bg-brand-700"
        >
          Add product
        </Link>
      </div>

      {message && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-emerald-800">{message}</p>}
      {failure && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">{failure}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">The products could not be loaded.</p>}
      {loading && <p className="mt-6 text-slate-600" aria-live="polite">Loading products...</p>}

      {data && (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">Products</caption>
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Name</th>
                <th scope="col" className="px-4 py-3 font-semibold">Category</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Price</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Stock</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {items.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-600">No products found.</td></tr>
              )}
              {items.map((product) => (
                <tr key={product.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{product.name}</td>
                  <td className="px-4 py-3 text-slate-700">{product.category}</td>
                  <td className="px-4 py-3 text-right text-slate-900">{formatPrice(product.price)}</td>
                  <td className={`px-4 py-3 text-right font-medium ${product.stock === 0 ? 'text-red-700' : product.stock <= LOW_STOCK ? 'text-amber-700' : 'text-slate-900'}`}>
                    {product.stock}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link to={`/admin/products/${product.id}/edit`} className="font-semibold text-brand-700 hover:underline">
                      Edit
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleDelete(product)}
                      className="ml-4 font-semibold text-red-700 hover:underline"
                    >
                      Delete
                    </button>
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
