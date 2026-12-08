// Authentication service: one set of functions, two back ends.
//
//   VITE_USE_MOCK_AUTH=true (default) -> demo accounts stored in this browser, no AWS needed
//   VITE_USE_MOCK_AUTH=false          -> the real AWS Cognito user pool
//
// The rest of the app only uses the functions exported at the bottom, so switching from the demo
// to Cognito is a change in .env and needs no changes to any page.
//
// Cognito settings (public values, never secrets) are read from .env:
//   VITE_COGNITO_USER_POOL_ID   e.g. eu-central-1_AbCdEfGhI
//   VITE_COGNITO_CLIENT_ID      the app client id (an app client WITHOUT a secret)
import { PASSWORD_RULES, isStrongPassword } from '../utils/validation.js'

export const isMockAuth = import.meta.env.VITE_USE_MOCK_AUTH !== 'false'
export const DEMO_CODE = '123456' // verification code accepted in demo mode

export class AuthError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

// Cognito puts the user's groups in the token. Group "admin" -> admin role, everyone else -> customer.
export const roleFromGroups = (groups = []) => (groups.includes('admin') ? 'admin' : 'customer')

const delay = (ms = 400) => new Promise((resolve) => setTimeout(resolve, ms))

// ---------------------------------------------------------------------------
// Demo mode (no AWS). Passwords are kept in plain text in this browser's storage.
// That is only acceptable for a demo: it never happens in Cognito mode.
// ---------------------------------------------------------------------------
const USERS_KEY = 'cloudshop_mock_users'
const SESSION_KEY = 'cloudshop_mock_session'

export const DEMO_ACCOUNTS = [
  { name: 'Admin User', email: 'admin@example.com', password: 'Admin@1234', groups: ['admin'] },
  { name: 'Demo Customer', email: 'demo@example.com', password: 'Demo@1234', groups: ['customer'] },
]

const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value))
const sameEmail = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()

function mockUsers() {
  let users = read(USERS_KEY, null)
  if (!users) {
    users = DEMO_ACCOUNTS.map((account, index) => ({ ...account, id: `demo-user-${index + 1}`, confirmed: true }))
    write(USERS_KEY, users)
  }
  return users
}

const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  groups: user.groups,
  role: roleFromGroups(user.groups),
})

const mock = {
  async signUp({ name, email, password }) {
    await delay()
    if (!isStrongPassword(password)) throw new AuthError('InvalidPasswordException', `Password too weak. ${PASSWORD_RULES}`)
    const users = mockUsers()
    if (users.some((user) => sameEmail(user.email, email))) {
      throw new AuthError('UsernameExistsException', 'An account with this email already exists.')
    }
    users.push({ id: `demo-user-${Date.now()}`, name: name.trim(), email: email.trim(), password, groups: ['customer'], confirmed: false })
    write(USERS_KEY, users)
  },

  async confirmSignUp({ email, code }) {
    await delay()
    const users = mockUsers()
    const user = users.find((item) => sameEmail(item.email, email))
    if (!user) throw new AuthError('UserNotFoundException', 'No account found for this email.')
    if (code.trim() !== DEMO_CODE) throw new AuthError('CodeMismatchException', 'That code is not correct.')
    user.confirmed = true
    write(USERS_KEY, users)
  },

  async resendCode() {
    await delay(200)
  },

  async signIn({ email, password }) {
    await delay()
    const user = mockUsers().find((item) => sameEmail(item.email, email))
    if (!user || user.password !== password) throw new AuthError('NotAuthorizedException', 'Incorrect email or password.')
    if (!user.confirmed) throw new AuthError('UserNotConfirmedException', 'Please confirm your email address first.')
    write(SESSION_KEY, { email: user.email })
    return publicUser(user)
  },

  async signOut() {
    localStorage.removeItem(SESSION_KEY)
  },

  async getCurrentUser() {
    const session = read(SESSION_KEY, null)
    if (!session) return null
    const user = mockUsers().find((item) => item.email === session.email)
    return user ? publicUser(user) : null
  },

  async getIdToken() {
    return (await mock.getCurrentUser()) ? 'demo-token' : null
  },

  // Understood only by a LOCAL backend started with DEV_AUTH=true (see app/auth.py).
  async getAccessToken() {
    const user = await mock.getCurrentUser()
    return user ? `demo:${user.id}:${user.role}` : null
  },

  // Like Cognito, this succeeds even for unknown emails, so nobody can find out who has an account.
  async forgotPassword() {
    await delay()
  },

  async confirmForgotPassword({ email, code, newPassword }) {
    await delay()
    const users = mockUsers()
    const user = users.find((item) => sameEmail(item.email, email))
    if (!user || code.trim() !== DEMO_CODE) throw new AuthError('CodeMismatchException', 'That code is not correct.')
    if (!isStrongPassword(newPassword)) throw new AuthError('InvalidPasswordException', `Password too weak. ${PASSWORD_RULES}`)
    user.password = newPassword
    write(USERS_KEY, users)
  },
}

// ---------------------------------------------------------------------------
// Real AWS Cognito (library: amazon-cognito-identity-js, loaded only when needed)
// ---------------------------------------------------------------------------
let libraryPromise
const library = () => (libraryPromise ??= import('amazon-cognito-identity-js'))

async function getPool() {
  const { CognitoUserPool } = await library()
  const UserPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID
  const ClientId = import.meta.env.VITE_COGNITO_CLIENT_ID
  if (!UserPoolId || !ClientId) {
    throw new AuthError(
      'ConfigError',
      'Cognito is not set up yet. Add VITE_COGNITO_USER_POOL_ID and VITE_COGNITO_CLIENT_ID to .env, or set VITE_USE_MOCK_AUTH=true.'
    )
  }
  return new CognitoUserPool({ UserPoolId, ClientId })
}

const FRIENDLY_MESSAGES = {
  NotAuthorizedException: 'Incorrect email or password.',
  UserNotFoundException: 'Incorrect email or password.',
  UsernameExistsException: 'An account with this email already exists.',
  CodeMismatchException: 'That code is not correct.',
  ExpiredCodeException: 'That code has expired. Request a new one.',
  InvalidPasswordException: `Password too weak. ${PASSWORD_RULES}`,
  LimitExceededException: 'Too many attempts. Please wait a while and try again.',
  TooManyRequestsException: 'Too many attempts. Please wait a while and try again.',
}

const toAuthError = (error) => {
  if (error instanceof AuthError) return error
  const code = error?.code || error?.name || 'Error'
  return new AuthError(code, FRIENDLY_MESSAGES[code] || error?.message || 'Something went wrong.')
}

const userFromSession = (session) => {
  const claims = session.getIdToken().decodePayload()
  const groups = claims['cognito:groups'] || []
  return { id: claims.sub, email: claims.email, name: claims.name || claims.email, groups, role: roleFromGroups(groups) }
}

// Wraps the library's callback style into a promise
const call = (start) =>
  new Promise((resolve, reject) => start((error, result) => (error ? reject(toAuthError(error)) : resolve(result))))

async function getCognitoUser(email) {
  const pool = await getPool()
  const { CognitoUser } = await library()
  return new CognitoUser({ Username: email.trim(), Pool: pool })
}

const cognito = {
  async signUp({ name, email, password }) {
    const pool = await getPool()
    const { CognitoUserAttribute } = await library()
    const attributes = [
      new CognitoUserAttribute({ Name: 'email', Value: email.trim() }),
      new CognitoUserAttribute({ Name: 'name', Value: name.trim() }),
    ]
    await call((done) => pool.signUp(email.trim(), password, attributes, null, done))
  },

  async confirmSignUp({ email, code }) {
    const user = await getCognitoUser(email)
    await call((done) => user.confirmRegistration(code.trim(), true, done))
  },

  async resendCode({ email }) {
    const user = await getCognitoUser(email)
    await call((done) => user.resendConfirmationCode(done))
  },

  async signIn({ email, password }) {
    const user = await getCognitoUser(email)
    const { AuthenticationDetails } = await library()
    const details = new AuthenticationDetails({ Username: email.trim(), Password: password })
    return new Promise((resolve, reject) =>
      user.authenticateUser(details, {
        onSuccess: (session) => resolve(userFromSession(session)),
        onFailure: (error) => reject(toAuthError(error)),
        newPasswordRequired: () =>
          reject(new AuthError('NewPasswordRequired', 'You must set a new password. Please use "Forgot password".')),
      })
    )
  },

  async signOut() {
    const pool = await getPool()
    pool.getCurrentUser()?.signOut()
  },

  async getCurrentUser() {
    const pool = await getPool()
    const current = pool.getCurrentUser()
    if (!current) return null
    return new Promise((resolve) =>
      current.getSession((error, session) => resolve(error || !session?.isValid() ? null : userFromSession(session)))
    )
  },

  // The ID token holds who the user is (name, email). It is NOT sent to the backend.
  async getIdToken() {
    const pool = await getPool()
    const current = pool.getCurrentUser()
    if (!current) return null
    return new Promise((resolve) =>
      current.getSession((error, session) => resolve(error || !session?.isValid() ? null : session.getIdToken().getJwtToken()))
    )
  },

  // The ACCESS token is what the backend wants: "Authorization: Bearer <access token>".
  // (app/auth.py rejects anything whose token_use is not "access".) getSession refreshes it when it has expired.
  async getAccessToken() {
    const pool = await getPool()
    const current = pool.getCurrentUser()
    if (!current) return null
    return new Promise((resolve) =>
      current.getSession((error, session) => resolve(error || !session?.isValid() ? null : session.getAccessToken().getJwtToken()))
    )
  },

  async forgotPassword({ email }) {
    const user = await getCognitoUser(email)
    await new Promise((resolve, reject) =>
      user.forgotPassword({ onSuccess: resolve, onFailure: (error) => reject(toAuthError(error)) })
    )
  },

  async confirmForgotPassword({ email, code, newPassword }) {
    const user = await getCognitoUser(email)
    await new Promise((resolve, reject) =>
      user.confirmPassword(code.trim(), newPassword, { onSuccess: resolve, onFailure: (error) => reject(toAuthError(error)) })
    )
  },
}

const backend = isMockAuth ? mock : cognito

export const signUp = (args) => backend.signUp(args)
export const confirmSignUp = (args) => backend.confirmSignUp(args)
export const resendCode = (args) => backend.resendCode(args)
export const signIn = (args) => backend.signIn(args)
export const signOut = () => backend.signOut()
export const getCurrentUser = () => backend.getCurrentUser()
export const getIdToken = () => backend.getIdToken()
export const getAccessToken = () => backend.getAccessToken()
export const forgotPassword = (args) => backend.forgotPassword(args)
export const confirmForgotPassword = (args) => backend.confirmForgotPassword(args)