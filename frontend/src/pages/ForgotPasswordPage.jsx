import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthCard from '../components/AuthCard.jsx'
import FormField from '../components/FormField.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useFormState } from '../hooks/useFormState.js'
import { fieldClass } from '../utils/formStyles.js'
import { validateForgotPassword } from '../utils/validation.js'

// Step 1 of resetting a password: ask for the email address. Cognito sends a code to it.
export default function ForgotPasswordPage() {
  const navigate = useNavigate()
  const { forgotPassword } = useAuth()
  const { values, errors, setValue, handleBlur, validateAll } = useFormState({ email: '' }, validateForgotPassword, ['email'])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitting || !validateAll()) return

    setSubmitting(true)
    setError('')
    const email = values.email.trim()
    const result = await forgotPassword(email)
    if (result.success) {
      navigate('/reset-password', { state: { email } })
    } else {
      setError(result.error)
      setSubmitting(false)
    }
  }

  return (
    <AuthCard
      title="Forgot your password?"
      subtitle="Enter your email address and we will send you a code to reset it."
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

        <button
          type="submit"
          disabled={submitting}
          className="h-12 w-full rounded-lg bg-brand-600 font-semibold text-white hover:bg-brand-700 disabled:cursor-wait disabled:bg-brand-500"
        >
          {submitting ? 'Sending…' : 'Send reset code'}
        </button>
      </form>
    </AuthCard>
  )
}