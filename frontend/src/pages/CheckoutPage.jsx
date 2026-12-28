import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import FormField from '../components/FormField.jsx'
import ProductImage from '../components/ProductImage.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useCart } from '../hooks/useCart.js'
import { createOrder } from '../services/orderService.js'
import { formatPrice } from '../utils/format.js'
import { fieldClass } from '../utils/formStyles.js'
import { COUNTRIES, DEFAULT_COUNTRY, PAYMENT_METHODS } from '../utils/payment.js'
import { validateCheckout } from '../utils/validation.js'

const newOrderKey = () => crypto.randomUUID()

// The order in which fields appear (the first invalid one gets the keyboard focus)
const FIELD_ORDER = ['fullName', 'email', 'street', 'postalCode', 'city', 'country']

const INITIAL_VALUES = {
  fullName: '',
  email: '',
  street: '',
  postalCode: '',
  city: '',
  country: DEFAULT_COUNTRY,
  paymentMethod: 'card',
}

export default function CheckoutPage() {
  const navigate = useNavigate()
  const { items, totals, clearCart } = useCart()
  const { user } = useAuth()
  const [values, setValues] = useState({ ...INITIAL_VALUES, fullName: user?.name || '', email: user?.email || '' })
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  // One key per order attempt. A network error keeps it, so pressing the button
  // again cannot create a second order; an answer from the server starts a new one.
  const orderKey = useRef(newOrderKey())
  const [submitError, setSubmitError] = useState('')

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-20 text-center sm:px-6 lg:px-8">
        <h1 className="text-2xl font-bold text-slate-900">Your cart is empty</h1>
        <p className="mt-2 text-slate-600">Add some products before you check out.</p>
        <Link
          to="/products"
          className="mt-6 inline-flex h-12 items-center rounded-lg bg-brand-600 px-6 font-semibold text-white hover:bg-brand-700"
        >
          Start shopping
        </Link>
      </div>
    )
  }

  // Updates a field. Fields that already show an error are re-checked while the person types.
  const setValue = (name, value) => {
    const next = { ...values, [name]: value }
    setValues(next)
    if (Object.keys(errors).length > 0) {
      const fresh = validateCheckout(next)
      setErrors(Object.fromEntries(Object.keys(errors).filter((key) => fresh[key]).map((key) => [key, fresh[key]])))
    }
  }

  // Checks one field when the person leaves it
  const handleBlur = (name) => {
    const fresh = validateCheckout(values)
    setErrors((previous) => {
      const next = { ...previous }
      if (fresh[name]) next[name] = fresh[name]
      else delete next[name]
      return next
    })
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitting) return

    const found = validateCheckout(values)
    setErrors(found)
    const firstInvalid = FIELD_ORDER.find((name) => found[name])
    if (firstInvalid) {
      document.getElementById(firstInvalid)?.focus()
      return
    }

    setSubmitting(true)
    setSubmitError('')
    try {
      const order = await createOrder({
        items,
        totals,
        userId: user.id,
        idempotencyKey: orderKey.current,
        paymentMethod: values.paymentMethod,
        shippingAddress: {
          fullName: values.fullName.trim(),
          email: values.email.trim(),
          street: values.street.trim(),
          postalCode: values.postalCode.trim(),
          city: values.city.trim(),
          country: values.country,
        },
      })
      clearCart()
      // replace: the Back button should not return to an empty checkout
      navigate(`/order-confirmation/${order.id}`, { replace: true })
    } catch (error) {
      if (error.status) orderKey.current = newOrderKey() // the server answered: next try is a new order
      // 409 = not enough stock; the backend says which product.
      setSubmitError(error.status === 409 && error.detail
          ? `${error.detail}. Please update your cart.`
          : error.status === 429
            ? 'Too many orders in a short time. Please wait a few seconds and try again.'
            : 'Your order could not be placed. Please try again.')
      setSubmitting(false)
    }
  }

  const renderInput = (name, label, props = {}) => (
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

  const hasErrors = Object.keys(errors).length > 0

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold text-slate-900">Checkout</h1>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_400px]">
        <form id="checkout-form" onSubmit={handleSubmit} noValidate className="space-y-8">
          {hasErrors && (
            <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm font-medium text-red-800">
              Please correct the highlighted fields.
            </p>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-bold text-slate-900">Shipping address</h2>
            <p className="mt-1 text-sm text-slate-600">All fields are required.</p>

            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">{renderInput('fullName', 'Full name', { autoComplete: 'name' })}</div>
              <div className="sm:col-span-2">{renderInput('email', 'Email address', { type: 'email', autoComplete: 'email' })}</div>
              <div className="sm:col-span-2">
                {renderInput('street', 'Street and house number', { autoComplete: 'street-address' })}
              </div>
              {renderInput('postalCode', 'Postal code', { autoComplete: 'postal-code', inputMode: 'numeric' })}
              {renderInput('city', 'City', { autoComplete: 'address-level2' })}
              <div className="sm:col-span-2">
                <FormField id="country" label="Country" error={errors.country}>
                  <select
                    id="country"
                    name="country"
                    value={values.country}
                    onChange={(event) => setValue('country', event.target.value)}
                    autoComplete="country-name"
                    className={fieldClass(errors.country)}
                  >
                    {COUNTRIES.map((country) => (
                      <option key={country} value={country}>
                        {country}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
            </div>
          </section>

          <fieldset className="rounded-2xl border border-slate-200 bg-white p-6">
            <legend className="px-1 text-lg font-bold text-slate-900">Payment method</legend>
            <p className="text-sm text-slate-600">This is a demo store. No payment is taken and no card details are needed.</p>
            <div className="mt-4 space-y-3">
              {PAYMENT_METHODS.map((method) => (
                <label
                  key={method.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${
                    values.paymentMethod === method.id ? 'border-brand-600 bg-brand-50' : 'border-slate-300 bg-white hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={method.id}
                    checked={values.paymentMethod === method.id}
                    onChange={() => setValue('paymentMethod', method.id)}
                    className="mt-1 h-5 w-5 accent-brand-600"
                  />
                  <span>
                    <span className="block font-semibold text-slate-900">{method.label}</span>
                    <span className="block text-sm text-slate-600">{method.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </form>

        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-6 lg:sticky lg:top-24">
          <h2 className="text-lg font-bold text-slate-900">Order summary</h2>

          <ul className="mt-4 divide-y divide-slate-200">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-3">
                <ProductImage product={item} className="h-14 w-14 shrink-0 rounded-lg" iconClassName="h-6 w-6" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
                  <p className="text-sm text-slate-600">Qty {item.quantity}</p>
                </div>
                <p className="text-sm font-semibold text-slate-900">{formatPrice(item.price * item.quantity)}</p>
              </li>
            ))}
          </ul>

          <dl className="mt-2 space-y-3 border-t border-slate-200 pt-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-600">Subtotal</dt>
              <dd className="font-medium text-slate-900">{formatPrice(totals.subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Shipping</dt>
              <dd className="font-medium text-slate-900">{totals.shipping === 0 ? 'Free' : formatPrice(totals.shipping)}</dd>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-slate-900">
              <dt>Total</dt>
              <dd>{formatPrice(totals.total)}</dd>
            </div>
          </dl>

          {submitError && (
            <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {submitError}
            </p>
          )}

          <button
            type="submit"
            form="checkout-form"
            disabled={submitting}
            className="mt-6 h-12 w-full rounded-lg bg-brand-600 font-semibold text-white hover:bg-brand-700 disabled:cursor-wait disabled:bg-brand-500"
          >
            {submitting ? 'Placing order…' : `Place order · ${formatPrice(totals.total)}`}
          </button>
          <Link to="/cart" className="mt-3 flex h-11 items-center justify-center text-sm font-semibold text-brand-700 hover:underline">
            Back to cart
          </Link>
        </aside>
      </div>
    </div>
  )
}
