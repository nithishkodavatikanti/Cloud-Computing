const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const POSTAL_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 -]{1,8}[A-Za-z0-9]$/

// Checks the checkout form. Returns an object with one message per invalid field,
// for example { email: 'Enter a valid email address.' }. An empty object means everything is valid.
export function validateCheckout(values) {
  const errors = {}
  const fullName = (values.fullName || '').trim()
  const email = (values.email || '').trim()
  const street = (values.street || '').trim()
  const postalCode = (values.postalCode || '').trim()
  const city = (values.city || '').trim()

  if (!fullName) errors.fullName = 'Enter your full name.'
  else if (fullName.length < 2) errors.fullName = 'Your name is too short.'

  if (!email) errors.email = 'Enter your email address.'
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address, like name@example.com.'

  if (!street) errors.street = 'Enter your street and house number.'
  else if (street.length < 3) errors.street = 'Enter your street and house number.'

  if (!postalCode) errors.postalCode = 'Enter your postal code.'
  else if (values.country === 'Germany' && !/^\d{5}$/.test(postalCode)) errors.postalCode = 'German postal codes have 5 digits.'
  else if (!POSTAL_CODE_PATTERN.test(postalCode)) errors.postalCode = 'Enter a valid postal code.'

  if (!city) errors.city = 'Enter your city.'
  else if (city.length < 2) errors.city = 'Enter your city.'

  if (!values.country) errors.country = 'Choose a country.'
  if (!values.paymentMethod) errors.paymentMethod = 'Choose a payment method.'

  return errors
}


// ---------------------------------------------------------------------------
// Account forms (login, register, confirm email)
// ---------------------------------------------------------------------------

// Same rules as the Cognito user pool.
export const PASSWORD_RULES = 'At least 8 characters, with an upper-case letter, a lower-case letter, a number and a symbol.'

export const isStrongPassword = (password = '') =>
  password.length >= 8 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password)

export function validateLogin(values) {
  const errors = {}
  const email = (values.email || '').trim()

  if (!email) errors.email = 'Enter your email address.'
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address, like name@example.com.'

  if (!values.password) errors.password = 'Enter your password.'
  return errors
}

export function validateRegister(values) {
  const errors = {}
  const fullName = (values.fullName || '').trim()
  const email = (values.email || '').trim()

  if (!fullName) errors.fullName = 'Enter your full name.'
  else if (fullName.length < 2) errors.fullName = 'Your name is too short.'

  if (!email) errors.email = 'Enter your email address.'
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address, like name@example.com.'

  if (!values.password) errors.password = 'Create a password.'
  else if (!isStrongPassword(values.password)) errors.password = PASSWORD_RULES

  if (!values.confirmPassword) errors.confirmPassword = 'Repeat your password.'
  else if (values.confirmPassword !== values.password) errors.confirmPassword = 'The passwords do not match.'

  return errors
}

export function validateConfirmEmail(values) {
  const errors = {}
  const email = (values.email || '').trim()
  const code = (values.code || '').trim()

  if (!email) errors.email = 'Enter your email address.'
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address, like name@example.com.'

  if (!code) errors.code = 'Enter the 6-digit code from your email.'
  else if (!/^\d{6}$/.test(code)) errors.code = 'The code has 6 digits.'

  return errors
}


// ---------------------------------------------------------------------------
// Forgot and reset password
// ---------------------------------------------------------------------------

export function validateForgotPassword(values) {
  const errors = {}
  const email = (values.email || '').trim()

  if (!email) errors.email = 'Enter your email address.'
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address, like name@example.com.'

  return errors
}

export function validateResetPassword(values) {
  // The email address and the 6-digit code follow the same rules as on the confirm-email page
  const errors = validateConfirmEmail({ email: values.email, code: values.code })

  if (!values.newPassword) errors.newPassword = 'Create a new password.'
  else if (!isStrongPassword(values.newPassword)) errors.newPassword = PASSWORD_RULES

  if (!values.confirmPassword) errors.confirmPassword = 'Repeat your new password.'
  else if (values.confirmPassword !== values.newPassword) errors.confirmPassword = 'The passwords do not match.'

  return errors
}