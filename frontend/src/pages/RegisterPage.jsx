import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import AuthCard from '../components/AuthCard.jsx'
import FormField from '../components/FormField.jsx'
import PasswordInput from '../components/PasswordInput.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useFormState } from '../hooks/useFormState.js'
import { fieldClass } from '../utils/formStyles.js'
import { PASSWORD_RULES, validateRegister } from '../utils/validation.js'

export default function RegisterPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = location.state?.from // the page the person was trying to open before
  const { register, isAuthenticated, isLoading } = useAuth()
  const { values, errors, setValue, handleBlur, validateAll } = useFormState(
    { fullName: '', email: '', password: '', confirmPassword: '' },
    validateRegister,
    ['fullName', 'email', 'password', 'confirmPassword']
  )
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  if (isLoading) return null
  if (isAuthenticated) return <Navigate to="/" replace />

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitting || !validateAll()) return

    setSubmitting(true)
    setError('')
    const email = values.email.trim()
    const result = await register(values.fullName.trim(), email, values.password)
    if (result.success) {
      // Cognito emails a verification code. The next page asks for it.
      navigate('/confirm-email', { state: { email, from } })
    } else {
      setError(result.error)
      setSubmitting(false)
    }
  }

  const textField = (name, label, props = {}) => (
    <FormField id={name} label={label} error={errors[name]}>
      <input
        id={name}
        name={name}
        value={values[name]}
        onChange={(event) => setValue(name, event.target.value)}
        onBlur={() => handleBlur(name)}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={errors[name] ? `${name}-error` : undefined}
        className={fieldClass(errors[name])}
        {...props}
      />
    </FormField>
  )

  return (
    <AuthCard
      title="Create your account"
      subtitle="It only takes a minute. We will send a code to your email address."
      footer={
        <>
          Already have an account?{' '}
                    <Link to="/login" state={{ from }} className="font-semibold text-brand-700 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      {error && (
        <p role="alert" className="mb-5 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {textField('fullName', 'Full name', { autoComplete: 'name' })}
        {textField('email', 'Email address', { type: 'email', autoComplete: 'email' })}

        <div>
          <FormField id="password" label="Password" error={errors.password}>
            <PasswordInput
              id="password"
              value={values.password}
              onChange={(event) => setValue('password', event.target.value)}
              onBlur={() => handleBlur('password')}
              hasError={Boolean(errors.password)}
              autoComplete="new-password"
              describedBy={errors.password ? 'password-error' : 'password-hint'}
            />
          </FormField>
          {!errors.password && (
            <p id="password-hint" className="mt-1.5 text-sm text-slate-600">
              {PASSWORD_RULES}
            </p>
          )}
        </div>

        <FormField id="confirmPassword" label="Repeat password" error={errors.confirmPassword}>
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
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </AuthCard>
  )
}