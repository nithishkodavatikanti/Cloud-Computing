import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import ProductCard from '../components/ProductCard.jsx'
import { CardSkeleton } from '../components/ProductSection.jsx'
import { SORT_OPTIONS, getCategories, getProducts } from '../services/productService.js'
import { useAsync } from '../hooks/useAsync.js'

const PAGE_SIZE = 8

const chipClass = (active) =>
  `h-10 rounded-full border px-4 text-sm font-medium transition-colors ${
    active
      ? 'border-brand-600 bg-brand-600 text-white'
      : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
  }`

const pagerButtonClass =
  'h-11 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50'

export default function ProductListPage() {
  const [searchParams, setSearchParams] = useSearchParams()

  // The filters live in the address bar, e.g. /products?category=Books&sort=price-asc&page=2
  const search = searchParams.get('search') || ''
  const category = searchParams.get('category') || ''
  const sort = searchParams.get('sort') || 'featured'
  const page = Math.max(1, Number(searchParams.get('page')) || 1)

  const products = useAsync(
    () => getProducts({ search, category, sort, page, pageSize: PAGE_SIZE }),
    [search, category, sort, page]
  )
  const categories = useAsync(() => getCategories(), [])

  // Changes one or more address parameters. Empty values are removed.
  // Changing a filter goes back to page 1.
  const updateParams = (changes) => {
    const next = new URLSearchParams(searchParams)
    Object.entries(changes).forEach(([key, value]) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
    if (!('page' in changes)) next.delete('page')
    setSearchParams(next)
  }

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [page])

  const total = products.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const items = !products.loading && products.data ? products.data.items : null
  const title = search ? `Results for “${search}”` : category || 'All products'

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">{title}</h1>
          <p className="mt-1 text-slate-600" aria-live="polite">
            {products.loading ? 'Loading…' : `${total} ${total === 1 ? 'product' : 'products'}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="sort" className="text-sm font-medium text-slate-700">
            Sort by
          </label>
          <select
            id="sort"
            value={sort}
            onChange={(event) => updateParams({ sort: event.target.value === 'featured' ? '' : event.target.value })}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Category filter */}
      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        <button type="button" className={chipClass(!category)} aria-pressed={!category} onClick={() => updateParams({ category: '' })}>
          All
        </button>
        {categories.data?.map((item) => (
          <button
            key={item.name}
            type="button"
            className={chipClass(category === item.name)}
            aria-pressed={category === item.name}
            onClick={() => updateParams({ category: item.name })}
          >
            {item.name}
          </button>
        ))}
      </div>

      {search && (
        <p className="mt-4 text-sm text-slate-700">
          Searching for <strong>{search}</strong>{' '}
          <button type="button" onClick={() => updateParams({ search: '' })} className="font-semibold text-brand-700 underline">
            Clear search
          </button>
        </p>
      )}

      {/* Results */}
      <div className="mt-8">
        {products.error && (
          <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">
            Could not load products. Please try again later.
          </p>
        )}

        {products.loading && (
          <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
            {Array.from({ length: PAGE_SIZE }, (_, index) => (
              <CardSkeleton key={index} />
            ))}
          </div>
        )}

        {items && items.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
            <h2 className="text-xl font-semibold text-slate-900">No products found</h2>
            <p className="mt-2 text-slate-600">Try a different search or remove some filters.</p>
            <button
              type="button"
              onClick={() => setSearchParams({})}
              className="mt-6 h-11 rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
            >
              Clear all filters
            </button>
          </div>
        )}

        {items && items.length > 0 && (
          <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
            {items.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}

        {totalPages > 1 && items && items.length > 0 && (
          <nav aria-label="Pagination" className="mt-10 flex items-center justify-center gap-4">
            <button
              type="button"
              className={pagerButtonClass}
              disabled={page <= 1}
              onClick={() => updateParams({ page: page - 1 === 1 ? '' : String(page - 1) })}
            >
              Previous
            </button>
            <span className="text-sm text-slate-600">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              className={pagerButtonClass}
              disabled={!products.data?.hasNext}
              onClick={() => updateParams({ page: String(page + 1) })}
            >
              Next
            </button>
          </nav>
        )}
      </div>
    </div>
  )
}