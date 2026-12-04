import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { localDiningApi } from '../services/localDiningApi'
import type { LocalStaffSession } from '../services/localDiningApi'

type LocalStaffAuthState = {
  session: LocalStaffSession | null
  token: string | null
  loading: boolean
  authError: string | null
  signIn: (username: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<{ error: string | null }>
}

const LocalStaffAuthContext = createContext<LocalStaffAuthState | null>(null)

export function LocalStaffAuthProvider({
  children,
  allowedRole = 'waiter',
}: {
  children: ReactNode
  allowedRole?: 'waiter' | 'kitchen'
}) {
  const tokenStorageKey = `nexora.${allowedRole}.session-token`
  const [session, setSession] = useState<LocalStaffSession | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const storedToken = window.sessionStorage.getItem(tokenStorageKey)
    if (!storedToken) {
      setLoading(false)
      return () => { active = false }
    }

    void localDiningApi.verifySession(storedToken).then(async (result) => {
      if (!active) return
      if (result.error !== null || result.data.role !== allowedRole) {
        window.sessionStorage.removeItem(tokenStorageKey)
        if (result.error === null) await localDiningApi.logout(storedToken)
        if (!active) return
        setAuthError(result.error ?? `This account does not have ${allowedRole} access.`)
      } else {
        setSession(result.data)
        setToken(storedToken)
      }
      if (active) setLoading(false)
    })

    return () => { active = false }
  }, [allowedRole, tokenStorageKey])

  const signIn = useCallback(async (username: string, password: string) => {
    setAuthError(null)
    const result = await localDiningApi.login(username, password)
    if (result.error !== null) {
      setAuthError(result.error)
      return { error: result.error }
    }
    if (result.data.session.role !== allowedRole) {
      await localDiningApi.logout(result.data.token)
      const error = `This account does not have ${allowedRole} access.`
      setAuthError(error)
      return { error }
    }

    window.sessionStorage.setItem(tokenStorageKey, result.data.token)
    setToken(result.data.token)
    setSession(result.data.session)
    return { error: null }
  }, [allowedRole, tokenStorageKey])

  const signOut = useCallback(async () => {
    const result = token ? await localDiningApi.logout(token) : { data: null, error: null }
    window.sessionStorage.removeItem(tokenStorageKey)
    setToken(null)
    setSession(null)
    setAuthError(result.error)
    return { error: result.error }
  }, [token, tokenStorageKey])

  const value = useMemo(
    () => ({ session, token, loading, authError, signIn, signOut }),
    [session, token, loading, authError, signIn, signOut]
  )

  return <LocalStaffAuthContext.Provider value={value}>{children}</LocalStaffAuthContext.Provider>
}

export function useLocalStaffAuth() {
  const context = useContext(LocalStaffAuthContext)
  if (!context) throw new Error('useLocalStaffAuth must be used inside LocalStaffAuthProvider')
  return context
}
