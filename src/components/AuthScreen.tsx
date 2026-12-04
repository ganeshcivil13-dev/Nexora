import { useState } from 'react'
import { useAuth, type SignUpDetails } from '../lib/auth'

type Mode = 'login' | 'signup'

export default function AuthScreen() {
  const { signIn, signUp, authError } = useAuth()
  const [mode, setMode] = useState<Mode>('login')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const [restaurantName, setRestaurantName] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [mobile, setMobile] = useState('')
  const [address, setAddress] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)

    let result: { error: string | null }
    if (mode === 'signup') {
      const details: SignUpDetails = { restaurantName, ownerName, email, mobile, address, password }
      result = await signUp(details)
    } else {
      result = await signIn(email, password)
    }

    setBusy(false)
    if (result.error) setError(result.error)
  }

  function switchMode() {
    setMode(mode === 'login' ? 'signup' : 'login')
    setError('')
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="brand" style={{ paddingBottom: 20 }}>
          <div className="brand-icon">N</div>
          <div>
            <h2>NEXORA</h2>
            <small>SMART MENU</small>
          </div>
        </div>

        <h1 style={{ fontSize: 21, margin: '0 0 6px' }}>
          {mode === 'login' ? 'Owner Login' : 'Register Your Restaurant'}
        </h1>
        <p className="muted" style={{ margin: '0 0 18px' }}>
          {mode === 'login'
            ? 'Sign in to manage your restaurant.'
            : 'Create your account and get a private workspace for your restaurant.'}
        </p>

        <form onSubmit={handleSubmit} className="settings-form" style={{ gap: 14 }}>
          {mode === 'signup' && (
            <>
              <label>Restaurant Name
                <input value={restaurantName} onChange={(e) => setRestaurantName(e.target.value)} required placeholder="e.g. Sri Anandha Bhavan" />
              </label>
              <label>Owner Name
                <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required placeholder="Your full name" />
              </label>
              <label>Mobile Number
                <input value={mobile} onChange={(e) => setMobile(e.target.value)} required placeholder="e.g. 98765 43210" inputMode="tel" />
              </label>
              <label>Restaurant Address
                <textarea value={address} onChange={(e) => setAddress(e.target.value)} required placeholder="Street, city" />
              </label>
            </>
          )}

          <label>Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
          </label>
          <label>Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} placeholder="At least 6 characters" />
          </label>

          {(error || authError) && <p className="error-text">{error || authError}</p>}

          <button className="primary-btn" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Restaurant Account'}
          </button>
        </form>

        <button className="text-btn" style={{ marginTop: 16 }} onClick={switchMode}>
          {mode === 'login' ? 'New here? Register your restaurant →' : 'Already have an account? Sign in →'}
        </button>
        <a className="waiter-back-link" href="/waiter">Waiter Login →</a>
      </div>
    </div>
  )
}
