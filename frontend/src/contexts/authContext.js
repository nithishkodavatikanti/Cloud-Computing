import { createContext } from 'react'

// The shared login state. Components read it with the useAuth() hook.
export const AuthContext = createContext(null)