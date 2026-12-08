import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import AuthCard from '../components/AuthCard.jsx'
import FormField from '../components/FormField.jsx'
import PasswordInput from '../components/PasswordInput.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useFormState } from '../hooks/useFormState.js'
import { DEMO_CODE } from '../services/authService.js'
import { fieldClass } from '../utils/formStyles.js'
import { PASSWORD_RULES, validateResetPassword } from '../utils/validation.js'

// Step 2 of resetting a password: the code from the email plus the new password.
export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { confirmForgotPassword, forgotPassword, isMockAuth } = useAuth()
  const { values, errors, setValue, handleBlur, validateAll } = useFormState(
    { email: location.state?.email || '', code: '', newPassword: '', confirmPassword: '' },
    validateResetPassword,
    ['email', 'code', 'newPassword', 'confirmPassword']
  )
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitting || !validateAll()) return

    setSubmitting(true)
    setError('')
    setInfo('')
    const email = values.email.trim()
    const result = await confirmForgotPassword(email, values.code, values.newPassword)
    if (result.success) {
      navigate('/login', { state: { email, notice: 'Your password has been changed. Sign in with your new password.' } })
    } else {
      setError(result.error)
      setSubmitting(false)
    }
  }

  const handleResend = async () => {
    setError('')
    setInfo('')
    if (!values.email.trim()) {
      setError('Enter your email address first.')
      return
    }
    const result = await forgotPassword(values.email.trim())
    if (result.success) setInfo('If an account exists for this email, we sent a new code.')
    else setError(result.error)
  }

  return (
    <AuthCard
      title="Reset your password"
      subtitle="If an account exists for this email address, we sent a 6-digit code to it."
      footer={
        <Link to="/login" className="font-semibold text-brand-700 hover:underline">
          Back to sign in
        </Link>
      }
    >
      {error && (
        <p role="alert" className="mb-5 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {info && (
        <p role="status" className="mb-5 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
          {info}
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

        <FormField id="code" label="Verification code" error={errors.code}>
          <input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={values.code}
            onChange={(event) => setValue('code', event.target.value)}
            onBlur={() => handleBlur('code')}
            aria-invalid={Boolean(errors.code)}
            aria-describedby={errors.code ? 'code-error' : undefined}
            className={`${fieldClass(errors.code)} tracking-widest`}
          />
        </FormField>

        <div>
          <FormField id="newPassword" label="New password" error={errors.newPassword}>
            <PasswordInput
              id="newPassword"
              value={values.newPassword}
              onChange={(event) => setValue('newPassword', event.target.value)}
              onBlur={() => handleBlur('newPassword')}
              hasError={Boolean(errors.newPassword)}
              autoComplete="new-password"
              describedBy={errors.newPassword ? 'newPassword-error' : 'newPassword-hint'}
            />
          </FormField>
          {!errors.newPassword && (
            <p id="newPassword-hint" className="mt-1.5 text-sm text-slate-600">
              {PASSWORD_RULES}
            </p>
          )}
        </div>

        <FormField id="confirmPassword" label="Repeat new password" error={errors.confirmPassword}>
          <PasswordInput
            id="confirmPassword"
            value={values.confirmPassword}
            onChange={(event) => setValue('confirmPassword', event.target.value)}
            onBlur={() => handleBlur('confirmPassword')}
            hasError={Boolean(errors.confirmPassword)}
            autoComplete="new-password"
            describedBy={errors.confirmPassword ? 'confirmPassword-error' : undefined}
          />
        </FormField>

        <button
          type="submit"
          disabled={submitting}
          className="h-12 w-full rounded-lg bg-brand-600 font-semibold text-white hover:bg-brand-700 disabled:cursor-wait disabled:bg-brand-500"
        >
          {submitting ? 'Changing password…' : 'Change password'}
        </button>
      </form>

      <button type="button" onClick={handleResend} className="mt-4 text-sm font-semibold text-brand-700 hover:underline">
        Send a new code
      </button>

      {isMockAuth && (
        <p className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Demo mode: no email is sent. Use the code <span className="font-mono font-semibold">{DEMO_CODE}</span>.
        </p>
      )}
    </AuthCard>
  )
}