import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAsync } from '../hooks/useAsync.js'
import { useAuth } from '../hooks/useAuth.js'
import { addReview, getReviews } from '../services/reviewService.js'

function Stars({ value, label }) {
  const full = Math.round(value || 0)
  return (
    <span className="text-amber-500" aria-label={label ?? `${value ?? 0} out of 5 stars`}>
      <span aria-hidden="true">{'★'.repeat(full)}{'☆'.repeat(5 - full)}</span>
    </span>
  )
}

const splitList = (text) => text.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 5)

function ReviewForm({ productId, onSaved }) {
  const [values, setValues] = useState({ rating: 5, title: '', body: '', pros: '', cons: '', author: '' })
  const [state, setState] = useState({ saving: false, error: '' })
  const set = (name) => (event) => setValues((v) => ({ ...v, [name]: event.target.value }))

  const submit = async (event) => {
    event.preventDefault()
    setState({ saving: true, error: '' })
    try {
      await addReview(productId, {
        rating: Number(values.rating),
        title: values.title.trim(),
        body: values.body.trim(),
        pros: splitList(values.pros),
        cons: splitList(values.cons),
        author: values.author.trim() || 'Customer',
      })
      onSaved()
    } catch (error) {
      const text =
        error.status === 409
          ? 'You have already reviewed this product.'
          : error.status === 503
            ? 'Reviews are unavailable right now. Please try again later.'
            : 'Your review could not be saved.'
      setState({ saving: false, error: text })
    }
  }

  const field = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none'
  return (
    <form onSubmit={submit} className="mt-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
      <h3 className="text-lg font-semibold text-slate-900 sm:col-span-2">Write a review</h3>
      <label className="text-sm text-slate-700">
        Rating
        <select value={values.rating} onChange={set('rating')} className={field}>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>{n} star{n > 1 ? 's' : ''}</option>
          ))}
        </select>
      </label>
      <label className="text-sm text-slate-700">
        Your name
        <input value={values.author} onChange={set('author')} maxLength={40} className={field} placeholder="Customer" />
      </label>
      <label className="text-sm text-slate-700 sm:col-span-2">
        Title
        <input value={values.title} onChange={set('title')} maxLength={120} className={field} />
      </label>
      <label className="text-sm text-slate-700 sm:col-span-2">
        Review
        <textarea value={values.body} onChange={set('body')} maxLength={2000} rows={3} className={field} />
      </label>
      <label className="text-sm text-slate-700">
        Pros (comma separated)
        <input value={values.pros} onChange={set('pros')} className={field} />
      </label>
      <label className="text-sm text-slate-700">
        Cons (comma separated)
        <input value={values.cons} onChange={set('cons')} className={field} />
      </label>
      {state.error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p>}
      <button
        type="submit"
        disabled={state.saving}
        className="rounded-lg bg-brand-600 px-5 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:bg-slate-300 sm:col-span-2 sm:justify-self-start"
      >
        {state.saving ? 'Saving…' : 'Post review'}
      </button>
    </form>
  )
}

export default function Reviews({ productId }) {
  const [version, setVersion] = useState(0)
  const { data, loading, error } = useAsync(() => getReviews(productId), [productId, version])
  const { isAuthenticated } = useAuth()

  return (
    <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8" aria-labelledby="reviews-title">
      <h2 id="reviews-title" className="text-2xl font-bold text-slate-900">Customer reviews</h2>
      {loading && <p className="mt-4 text-slate-500">Loading reviews…</p>}
      {error && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Reviews are unavailable right now. The rest of the shop works as usual.
        </p>
      )}
      {data && (
        <>
          <p className="mt-2 flex items-center gap-2 text-slate-700">
            <Stars value={data.rating.average} />
            {data.rating.count > 0
              ? `${data.rating.average.toFixed(1)} out of 5 · ${data.rating.count} review${data.rating.count > 1 ? 's' : ''}`
              : 'No reviews yet'}
          </p>
          <ul className="mt-6 space-y-4">
            {data.items.map((r) => (
              <li key={r.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <Stars value={r.rating} />
                  <span className="font-semibold text-slate-900">{r.title || 'Review'}</span>
                  {r.verifiedPurchase && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">Verified purchase</span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {r.author} · {new Date(r.createdAt).toLocaleDateString()}
                </p>
                {r.body && <p className="mt-3 text-slate-700">{r.body}</p>}
                {(r.pros.length > 0 || r.cons.length > 0) && (
                  <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                    {r.pros.length > 0 && <p className="text-emerald-800">Pros: {r.pros.join(', ')}</p>}
                    {r.cons.length > 0 && <p className="text-red-800">Cons: {r.cons.join(', ')}</p>}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {isAuthenticated ? (
            <ReviewForm productId={productId} onSaved={() => setVersion((v) => v + 1)} />
          ) : (
            <p className="mt-6 text-sm text-slate-700">
              <Link to="/login" className="font-semibold text-brand-700 underline">Sign in</Link> to write a review.
            </p>
          )}
        </>
      )}
    </section>
  )
}
