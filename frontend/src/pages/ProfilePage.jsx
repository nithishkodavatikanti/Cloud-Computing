import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'

const initialsOf = (name) =>
  name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

export default function ProfilePage() {
  const navigate = useNavigate()
  const { user, isAdmin, logout } = useAuth()

  const handleSignOut = async () => {
    await logout()
    navigate('/')
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-bold text-slate-900">My account</h1>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-4">
          <div
            aria-hidden="true"
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xl font-bold text-brand-700"
          >
            {initialsOf(user.name)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-xl font-bold text-slate-900">{user.name}</p>
            <p className="truncate text-slate-600">{user.email}</p>
          </div>
        </div>

        <dl className="mt-6 grid gap-4 border-t border-slate-200 pt-6 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-slate-600">Full name</dt>
            <dd className="font-medium text-slate-900">{user.name}</dd>
          </div>
          <div>
            <dt className="text-sm text-slate-600">Email address</dt>
            <dd className="font-medium text-slate-900">{user.email}</dd>
          </div>
          <div>
            <dt className="text-sm text-slate-600">Account type</dt>
            <dd className="font-medium text-slate-900">{isAdmin ? 'Administrator' : 'Customer'}</dd>
          </div>
        </dl>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-bold text-slate-900">Quick links</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            to="/account/orders"
            className="inline-flex h-11 items-center rounded-lg bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
          >
            My orders
          </Link>
          {isAdmin && (
            <Link
              to="/admin"
              className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Admin dashboard
            </Link>
          )}
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-bold text-slate-900">Security</h2>
        <p className="mt-1 text-sm text-slate-600">To change your password we send a code to your email address.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            to="/forgot-password"
            className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Change password
          </Link>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Sign out
          </button>
        </div>
      </section>
    </div>
  )
}