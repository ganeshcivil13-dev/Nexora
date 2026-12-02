import { useEffect, useState, useCallback, useMemo, createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { supabase, type Restaurant } from './supabase'

export type AuthUser = {
  id: string
  email: string
}

type AuthState = {
  user: AuthUser | null
  restaurant: Restaurant | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signUp: (details: SignUpDetails) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  refreshRestaurant: () => Promise<void>
}

export type SignUpDetails = {
  restaurantName: string
  ownerName: string
  email: string
  mobile: string
  address: string
  password: string
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
  const [loading, setLoading] = useState(true)

  const loadRestaurant = useCallback(async (userId: string): Promise<boolean> => {
    const { data, error } = await supabase
      .from('restaurants')
      .select('*')
      .eq('owner_id', userId)
      .maybeSingle()
    if (error) return false
    setRestaurant(data)
    return data !== null
  }, [])

  // Safety net: if an account exists without a restaurant row (e.g. an older
  // partial sign-up), create one so the owner is never locked out of the app.
  const ensureRestaurant = useCallback(async (userId: string, email: string) => {
    const loaded = await loadRestaurant(userId)
    if (loaded) return
    const { error } = await supabase.from('restaurants').insert({
      name: 'My Restaurant',
      email,
    })
    if (!error) await loadRestaurant(userId)
  }, [loadRestaurant])

  useEffect(() => {
    let mounted = true

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!mounted) return
      if (session?.user) {
        setUser({ id: session.user.id, email: session.user.email ?? '' })
        await ensureRestaurant(session.user.id, session.user.email ?? '')
      }
      setLoading(false)
    })

    supabase.auth.onAuthStateChange((_event, session) => {
      ;(async () => {
        if (session?.user) {
          setUser({ id: session.user.id, email: session.user.email ?? '' })
          await ensureRestaurant(session.user.id, session.user.email ?? '')
        } else {
          setUser(null)
          setRestaurant(null)
        }
      })()
    })

    return () => {
      mounted = false
    }
  }, [loadRestaurant, ensureRestaurant])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) return { error: error.message }
    return { error: null }
  }, [])

  const signUp = useCallback(async (details: SignUpDetails) => {
    const { email, password } = details
    const { data, error } = await supabase.auth.signUp({ email, password })
    if (error) return { error: error.message }
    if (!data.user) return { error: 'Registration failed. Please try again.' }

    const { error: restError } = await supabase.from('restaurants').insert({
      name: details.restaurantName,
      owner_name: details.ownerName,
      email: details.email,
      mobile: details.mobile,
      address: details.address,
      // owner_id defaults to auth.uid() server-side
    })
    if (restError) return { error: restError.message }

    await loadRestaurant(data.user.id)
    return { error: null }
  }, [loadRestaurant])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    setUser(null)
    setRestaurant(null)
  }, [])

  const value = useMemo(
    () => ({
      user,
      restaurant,
      loading,
      signIn,
      signUp,
      signOut,
      refreshRestaurant: async () => {
        if (user) await loadRestaurant(user.id)
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, restaurant, loading, signIn, signUp, signOut, loadRestaurant]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
