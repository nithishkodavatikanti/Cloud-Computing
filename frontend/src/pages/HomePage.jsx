import { Link } from 'react-router-dom'
import CategoryGrid from '../components/CategoryGrid.jsx'
import ProductSection from '../components/ProductSection.jsx'
import { CategoryIcon, ReturnIcon, ShieldIcon, TruckIcon } from '../components/icons.jsx'
import { getBestSellers, getFeaturedProducts } from '../services/productService.js'
import { FREE_SHIPPING_THRESHOLD, formatWholePrice } from '../utils/format.js'

const TRUST_ITEMS = [
  { Icon: TruckIcon, title: 'Free shipping', text: `On orders over ${formatWholePrice(FREE_SHIPPING_THRESHOLD)}` },
  { Icon: ReturnIcon, title: '30-day returns', text: 'Changed your mind? No problem' },
  { Icon: ShieldIcon, title: 'Secure checkout', text: 'Your details stay protected' },
]

// A large clickable promotional banner
function PromoBanner({ title, text, to, cta, className }) {
  return (
    <div className={`flex flex-col items-start justify-between gap-6 rounded-2xl p-8 text-white ${className}`}>
      <div>
        <h2 className="text-2xl font-bold">{title}</h2>
        <p className="mt-2 max-w-sm text-white/90">{text}</p>
      </div>
      <Link
        to={to}
        className="inline-flex h-11 items-center rounded-lg bg-white px-5 text-sm font-semibold text-slate-900 hover:bg-slate-100"
      >
        {cta}
      </Link>
    </div>
  )
}

export default function HomePage() {
  return (
    <>
      {/* Hero banner */}
      <section className="bg-linear-to-br from-brand-900 via-brand-700 to-brand-500 text-white">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:px-8 lg:py-20">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-brand-100">New season, new favourites</p>
            <h1 className="mt-3 text-4xl font-bold leading-tight sm:text-5xl">Everything you need, delivered to your door.</h1>
            <p className="mt-4 max-w-lg text-lg text-brand-100">
              Discover electronics, home essentials, fashion, sports gear and books at prices that make sense.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/products"
                className="inline-flex h-12 items-center rounded-lg bg-white px-6 font-semibold text-brand-700 hover:bg-brand-50"
              >
                Shop now
              </Link>
              <a
                href="#categories"
                className="inline-flex h-12 items-center rounded-lg border border-white/60 px-6 font-semibold text-white hover:bg-white/10"
              >
                Browse categories
              </a>
            </div>
          </div>

          <div className="hidden grid-cols-2 gap-4 lg:grid" aria-hidden="true">
            {['Electronics', 'Home & Kitchen', 'Fashion', 'Books'].map((category) => (
              <div key={category} className="flex h-36 items-center justify-center rounded-2xl bg-white/10">
                <CategoryIcon category={category} strokeWidth={1.5} className="h-14 w-14" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Trust strip */}
      <section className="border-b border-slate-200 bg-white">
        <ul className="mx-auto grid max-w-7xl gap-4 px-4 py-5 sm:grid-cols-3 sm:px-6 lg:px-8">
          {TRUST_ITEMS.map(({ Icon, title, text }) => (
            <li key={title} className="flex items-center gap-3">
              <Icon className="h-8 w-8 shrink-0 text-brand-600" />
              <div>
                <p className="font-semibold text-slate-900">{title}</p>
                <p className="text-sm text-slate-600">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <CategoryGrid />

      <ProductSection
        title="Featured products"
        subtitle="Hand-picked favourites from our team"
        fetcher={() => getFeaturedProducts(4)}
        viewAllTo="/products"
      />

      {/* Promotional banners */}
      <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid gap-6 md:grid-cols-2">
          <PromoBanner
            title="Upgrade your desk"
            text="Monitors, keyboards and audio for a better workday."
            to="/products?category=Electronics"
            cta="Shop Electronics"
            className="bg-linear-to-br from-slate-900 to-slate-700"
          />
          <PromoBanner
            title="Fresh for your kitchen"
            text="Coffee makers, cookware and bottles you will use every day."
            to="/products?category=Home%20%26%20Kitchen"
            cta="Shop Home & Kitchen"
            className="bg-linear-to-br from-orange-700 to-amber-700"
          />
        </div>
      </section>

      <ProductSection
        title="Best sellers"
        subtitle="What our customers buy the most"
        fetcher={() => getBestSellers(4)}
        viewAllTo="/products"
      />
    </>
  )
}