import { useEffect, useState, useCallback, useMemo, createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import type { Restaurant } from '../services/contracts'
import { services } from '../services'
import type { AuthUser, ServiceResult, SignUpDetails } from '../services/contracts'

type AuthState = {
  user: AuthUser | null
  restaurant: Restaurant | null
  loading: boolean
  authError: string | null
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signUp: (details: SignUpDetails) => Promise<{ error: string | null }>
  signOut: () => Promise<{ error: string | null }>
  refreshRestaurant: () => Promise<{ error: string | null }>
}

export type { AuthUser, SignUpDetails } from '../services/contracts'

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  const loadRestaurant = useCallback(async (userId: string): Promise<ServiceResult<Restaurant | null>> => {
    const result = await services.restaurants.getForOwner(userId)
    if (result.error !== null) return result
    setRestaurant(result.data)
    return result
  }, [])

  const ensureRestaurant = useCallback(async (userId: string, email: string): Promise<string | null> => {
    const loaded = await loadRestaurant(userId)
    if (loaded.error !== null) {
      const message = `Could not load restaurant: ${loaded.error}`
      setAuthError(message)
      return message
    }
    if (loaded.data) return null

    const created = await services.restaurants.create({ name: 'My Restaurant', email })
    if (created.error !== null) {
      const message = `Could not create restaurant: ${created.error}`
      setAuthError(message)
      return message
    }

    const reloaded = await loadRestaurant(userId)
    if (reloaded.error !== null) {
      const message = `Could not load restaurant: ${reloaded.error}`
      setAuthError(message)
      return message
    }
    if (!reloaded.data) {
      const message = 'Restaurant was created but could not be loaded.'
      setAuthError(message)
      return message
    }
    return null
  }, [loadRestaurant])

  useEffect(() => {
    let mounted = true

    const unsubscribe = services.auth.onAuthStateChange((nextUser) => {
      if (!mounted) return
      if (nextUser) {
        setUser(nextUser)
      }
      else {
        setUser(null)
        setRestaurant(null)
        setAuthError(null)
      }
    })

    void (async () => {
      const result = await services.auth.getSession()
      if (!mounted) return
      if (result.error !== null) {
        setAuthError(`Could not restore session: ${result.error}`)
      } else if (result.data) {
        setUser(result.data)
        await ensureRestaurant(result.data.id, result.data.email)
      }
      if (mounted) setLoading(false)
    })()

    return () => {
      mounted = false
      unsubscribe()
    }
  }, [ensureRestaurant])

  const signIn = useCallback(async (email: string, password: string) => {
    setAuthError(null)
    const result = await services.auth.signIn(email, password)
    if (result.error !== null) return { error: result.error }

    const session = await services.auth.getSession()
    if (session.error !== null) return { error: session.error }
    if (!session.data) return { error: 'Sign-in succeeded but no active session was returned.' }
    setUser(session.data)
    const restaurantError = await ensureRestaurant(session.data.id, session.data.email)
    if (restaurantError) return { error: restaurantError }
    return { error: null }
  }, [ensureRestaurant])

  const signUp = useCallback(async (details: SignUpDetails) => {
    setAuthError(null)
    const registered = await services.auth.signUp(details)
    if (registered.error !== null) return { error: registered.error }

    const created = await services.restaurants.create(details)
    if (created.error !== null) return { error: created.error }

    const loaded = await loadRestaurant(registered.data.id)
    if (loaded.error !== null) return { error: loaded.error }
    if (!loaded.data) return { error: 'Restaurant was created but could not be loaded.' }
    return { error: null }
  }, [loadRestaurant])

  const signOut = useCallback(async () => {
    const result = await services.auth.signOut()
    if (result.error !== null) {
      setAuthError(`Could not sign out: ${result.error}`)
      return { error: result.error }
    }
    setUser(null)
    setRestaurant(null)
    setAuthError(null)
    return { error: null }
  }, [])

  const value = useMemo(
    () => ({
      user,
      restaurant,
      loading,
      authError,
      signIn,
      signUp,
      signOut,
      refreshRestaurant: async () => {
        if (!user) return { error: 'Not signed in' }
        const result = await loadRestaurant(user.id)
        if (result.error !== null) return { error: result.error }
        return { error: null }
      },
    }),
    [user, restaurant, loading, authError, signIn, signUp, signOut, loadRestaurant]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
