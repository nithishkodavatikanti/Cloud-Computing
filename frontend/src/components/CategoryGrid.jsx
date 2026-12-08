import { Link } from 'react-router-dom'
import { CategoryIcon } from './icons.jsx'
import { categoryTheme } from '../utils/categoryTheme.js'
import { getCategories } from '../services/productService.js'
import { useAsync } from '../hooks/useAsync.js'

// "Shop by category" cards. Each one opens the product list filtered by that category.
export default function CategoryGrid() {
  const { data, loading, error } = useAsync(() => getCategories(), [])

  return (
    <section id="categories" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-10 sm:px-6 lg:px-8">
      <h2 className="text-2xl font-bold text-slate-900">Shop by category</h2>

      {error && (
        <p role="alert" className="mt-6 rounded-lg bg-red-50 p-4 text-red-700">
          Could not load categories. Please try again later.
        </p>
      )}

      <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {loading &&
          Array.from({ length: 5 }, (_, index) => (
            <li key={index} className="h-40 animate-pulse rounded-2xl bg-slate-200" aria-hidden="true" />
          ))}
        {data?.map((category) => (
          <li key={category.name}>
            <Link
              to={`/products?category=${encodeURIComponent(category.name)}`}
              className="flex h-full flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-center transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              <span className={`flex h-16 w-16 items-center justify-center rounded-full ${categoryTheme(category.name)}`}>
                <CategoryIcon category={category.name} className="h-8 w-8" />
              </span>
              <span className="font-semibold text-slate-900">{category.name}</span>
              <span className="text-sm text-slate-500">
                {category.count} {category.count === 1 ? 'product' : 'products'}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}