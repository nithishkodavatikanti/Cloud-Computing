import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'

// Wraps pages that need a login. Use it as a parent route:
//
//   <Route element={<RequireAuth />}>                 any logged-in user
//   <Route element={<RequireAuth role="admin" />}>    admins only
//
// IMPORTANT: this only decides what the browser shows. Anyone can change browser code,
// so the backend must check the Cognito token (and its groups) on every protected request.
export default function RequireAuth({ role }) {
  const { isAuthenticated, isLoading, user } = useAuth()
  const location = useLocation()

  // The saved login is still being restored. Do not redirect yet.
  if (isLoading) {
    return (
      <div className="py-20 text-center text-slate-600" aria-live="polite">
        Loading…
      </div>
    )
  }

  // Not logged in: go to the login page and come back here afterwards
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }

  // Logged in but without the required role
  if (role && user.role !== role) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
        <h1 className="text-2xl font-bold text-slate-900">Access denied</h1>
        <p className="mt-2 text-slate-600">You do not have permission to view this page.</p>
        <Link to="/" className="mt-6 inline-block rounded-lg bg-brand-600 px-5 py-2.5 font-semibold text-white hover:bg-brand-700">
          Back to home
        </Link>
      </div>
    )
  }

  return <Outlet />
}