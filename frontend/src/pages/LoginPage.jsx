import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import AuthCard from '../components/AuthCard.jsx'
import FormField from '../components/FormField.jsx'
import PasswordInput from '../components/PasswordInput.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useFormState } from '../hooks/useFormState.js'
import { DEMO_ACCOUNTS } from '../services/authService.js'
import { fieldClass } from '../utils/formStyles.js'
import { validateLogin } from '../utils/validation.js'

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { login, isAuthenticated, isLoading, isMockAuth } = useAuth()
  const { values, errors, setValue, handleBlur, validateAll } = useFormState(
    { email: location.state?.email || '', password: '' },
    validateLogin,
    ['email', 'password']
  )
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  // Where to go after logging in: the page that asked for a login, or the home page
  const from = location.state?.from || '/'
  const notice = location.state?.notice

  if (isLoading) return null
  if (isAuthenticated) return <Navigate to={from} replace />

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitting || !validateAll()) return

    setSubmitting(true)
    setError('')
    const result = await login(values.email.trim(), values.password)
    if (result.needsConfirmation) {
      navigate('/confirm-email', { state: { email: values.email.trim(), from } })
    } else if (!result.success) {
      setError(result.error)
      setSubmitting(false)
    }
    // On success the login state changes and this page redirects by itself
  }

  return (
    <AuthCard
      title="Sign in"
      subtitle="Welcome back! Sign in to check out and see your orders."
      footer={
        <>
          New to CloudShop?{' '}
          <Link to="/register" state={{ from }} className="font-semibold text-brand-700 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      {notice && (
        <p role="status" className="mb-5 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mb-5 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <FormField id="email" label="Email address" error={errors.email}>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            value={values.email}
            onChange={(event) => setValue('email', event.target.value)}
            onBlur={() => handleBlur('email')}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'email-error' : undefined}
            className={fieldClass(errors.email)}
          />
        </FormField>

        <FormField id="password" label="Password" error={errors.password}>
          <PasswordInput
            id="password"
            value={values.password}
            onChange={(event) => setValue('password', event.target.value)}
            onBlur={() => handleBlur('password')}
            hasError={Boolean(errors.password)}
            autoComplete="current-password"
            describedBy={errors.password ? 'password-error' : undefined}
          />
        </FormField>

        <div className="text-right">
          <Link to="/forgot-password" className="text-sm font-semibold text-brand-700 hover:underline">
            Forgot password?
          </Link>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="h-12 w-full rounded-lg bg-brand-600 font-semibold text-white hover:bg-brand-700 disabled:cursor-wait disabled:bg-brand-500"
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      {isMockAuth && (
        <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Demo mode: AWS Cognito is not connected</p>
          <ul className="mt-1 space-y-0.5">
            {DEMO_ACCOUNTS.map((account) => (
              <li key={account.email}>
                {account.groups[0]}: <span className="font-mono">{account.email}</span> / <span className="font-mono">{account.password}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </AuthCard>
  )
}