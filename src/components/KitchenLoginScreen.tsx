import { useState } from 'react'
import { useLocalStaffAuth } from '../lib/localStaffAuth'

export default function KitchenLoginScreen() {
  const { signIn, authError } = useLocalStaffAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const result = await signIn(username.trim(), password)
    setBusy(false)
    if (result.error) setError(result.error)
  }

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="kitchen-login-title">
        <div className="brand waiter-brand">
          <div className="brand-icon">N</div>
          <div>
            <h2>NEXORA</h2>
            <small>KITCHEN DISPLAY</small>
          </div>
        </div>
        <h1 id="kitchen-login-title">Kitchen Login</h1>
        <p className="muted">Sign in with your local Kitchen staff account to view and update KOT tickets.</p>
        <form className="settings-form" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            Username
            <input
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {(error || authError) && <p className="error-text" role="alert">{error || authError}</p>}
          <button className="primary-btn" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign In'}
          </button>
        </form>
        <a className="waiter-back-link" href="/">Return to Owner Login</a>
      </section>
    </main>
  )
}
