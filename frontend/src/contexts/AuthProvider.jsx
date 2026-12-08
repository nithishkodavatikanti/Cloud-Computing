import { useEffect, useMemo, useState } from 'react'
import { AuthContext } from './authContext.js'
import * as authService from '../services/authService.js'

// Runs an auth action and turns the outcome into { success, ... } so pages never need try/catch.
async function attempt(action) {
  try {
    return { success: true, ...(await action()) }
  } catch (error) {
    return { success: false, error: error.message || 'Something went wrong.', code: error.code }
  }
}

// Keeps track of who is logged in. `isLoading` is true while the saved login is being restored
// when the page opens, so protected pages know not to redirect too early.
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let active = true
    authService
      .getCurrentUser()
      .then((current) => active && setUser(current))
      .catch(() => {})
      .finally(() => active && setIsLoading(false))
    return () => {
      active = false
    }
  }, [])

  const value = useMemo(
    () => ({
      user, // { id, name, email, groups, role } or null
      isLoading,
      isAuthenticated: Boolean(user),
      isAdmin: user?.role === 'admin',
      isMockAuth: authService.isMockAuth,

      async login(email, password) {
        const result = await attempt(async () => ({ user: await authService.signIn({ email, password }) }))
        if (result.success) setUser(result.user)
        return { ...result, needsConfirmation: result.code === 'UserNotConfirmedException' }
      },

      register: (name, email, password) => attempt(() => authService.signUp({ name, email, password })),
      confirmSignUp: (email, code) => attempt(() => authService.confirmSignUp({ email, code })),
      resendCode: (email) => attempt(() => authService.resendCode({ email })),
      forgotPassword: (email) => attempt(() => authService.forgotPassword({ email })),
      confirmForgotPassword: (email, code, newPassword) =>
        attempt(() => authService.confirmForgotPassword({ email, code, newPassword })),

      async logout() {
        await authService.signOut()
        setUser(null)
      },

      getIdToken: authService.getIdToken, // the JWT for backend requests
    }),
    [user, isLoading]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}