import { useCallback, useEffect, useState } from 'react'
import { useLocalStaffAuth } from '../lib/localStaffAuth'
import { localDiningApi } from '../services/localDiningApi'
import type { KitchenTicketStatus, LocalKotTicket } from '../services/localDiningApi'

function statusLabel(status: string): string {
  return status === 'queued' ? 'NEW' : status.toUpperCase()
}

function displayTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function KitchenScreen() {
  const { session, token, signOut } = useLocalStaffAuth()
  const [tickets, setTickets] = useState<LocalKotTicket[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [streamMessage, setStreamMessage] = useState('Connecting to live updates…')
  const [busyAction, setBusyAction] = useState('')

  const refreshTickets = useCallback(async () => {
    if (!token) return
    const result = await localDiningApi.listKitchenTickets(token)
    if (result.error !== null) {
      setError(`Could not load kitchen tickets: ${result.error}`)
    } else {
      setTickets(result.data)
      setError('')
    }
    setLoading(false)
  }, [token])

  useEffect(() => {
    void refreshTickets()
  }, [refreshTickets])

  useEffect(() => {
    if (!token) return
    return localDiningApi.subscribeKitchenUpdates(
      token,
      () => { void refreshTickets() },
      setStreamMessage,
      () => setStreamMessage('Live updates connected.')
    )
  }, [refreshTickets, token])

  async function changeTicketStatus(ticket: LocalKotTicket, status: Exclude<KitchenTicketStatus, 'queued' | 'cancelled'>) {
    if (!token || busyAction) return
    setBusyAction(ticket.id)
    setError('')
    const result = await localDiningApi.updateKotStatus(token, ticket.id, status)
    if (result.error !== null) setError(`Could not update KOT #${ticket.kot_number}: ${result.error}`)
    else await refreshTickets()
    setBusyAction('')
  }

  async function markItemReady(itemId: string) {
    if (!token || busyAction) return
    setBusyAction(itemId)
    setError('')
    const result = await localDiningApi.markKotItemReady(token, itemId)
    if (result.error !== null) setError(`Could not mark item ready: ${result.error}`)
    else await refreshTickets()
    setBusyAction('')
  }

  async function handleSignOut() {
    const result = await signOut()
    if (result.error !== null) setError(`Signed out locally, but server logout failed: ${result.error}`)
  }

  if (!session || !token || session.role !== 'kitchen') return null

  return (
    <main className="kitchen-app">
      <header className="kitchen-header">
        <div className="waiter-brand">
          <div className="brand-icon">N</div>
          <div><strong>NEXORA</strong><small>KITCHEN DISPLAY</small></div>
        </div>
        <div className="waiter-user">
          <span>{session.name}</span>
          <span className="kitchen-live-state" role="status">
            {streamMessage || 'Live updates connected'}
          </span>
          <button type="button" className="secondary-btn" onClick={() => void handleSignOut()}>Sign Out</button>
        </div>
      </header>

      <div className="kitchen-content">
        <div className="waiter-section-heading">
          <div>
            <p className="waiter-eyebrow">KITCHEN OPERATIONS</p>
            <h1>Kitchen tickets</h1>
            <p className="muted">Incoming orders update automatically. Completed tickets remain available in the history.</p>
          </div>
          <button type="button" className="secondary-btn" disabled={loading} onClick={() => void refreshTickets()}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        {error && <p className="waiter-alert error-text" role="alert">{error}</p>}
        {loading ? <p className="muted">Loading kitchen tickets…</p> : tickets.length === 0 ? (
          <section className="kitchen-empty">
            <h2>No kitchen tickets</h2>
            <p className="muted">New orders will appear here as soon as they are submitted.</p>
          </section>
        ) : (
          <div className="kitchen-ticket-grid">
            {tickets.map((ticket) => (
              <article className={`kitchen-ticket ${ticket.status}`} key={ticket.id}>
                <header className="kitchen-ticket-heading">
                  <div>
                    <p className="waiter-eyebrow">KOT #{ticket.kot_number}</p>
                    <h2>Order #{ticket.order_number}</h2>
                  </div>
                  <span className={`kitchen-status ${ticket.status}`}>{statusLabel(ticket.status)}</span>
                </header>
                <div className="kitchen-ticket-meta">
                  <span><strong>Table {ticket.table_number}</strong>{ticket.guest_label ? ` · ${ticket.guest_label}` : ''}</span>
                  <span>Waiter: {ticket.waiter_name}</span>
                  <span>Received {displayTime(ticket.created_at)}</span>
                </div>

                <div className="kitchen-items">
                  {ticket.items.map((item) => (
                    <div className={`kitchen-item ${item.status}`} key={item.id}>
                      <div className="kitchen-item-main">
                        <strong>{item.quantity} × {item.name}</strong>
                        {item.nameTa && <span className="waiter-tamil-name">{item.nameTa}</span>}
                        {item.note && <p className="kitchen-item-note">Note: {item.note}</p>}
                        {item.kitchenStation && <small>Station: {item.kitchenStation}</small>}
                      </div>
                      <div className="kitchen-item-actions">
                        <span className={`kitchen-status ${item.status}`}>{statusLabel(item.status)}</span>
                        {ticket.status === 'preparing' && item.status === 'preparing' && (
                          <button
                            type="button"
                            className="primary-btn"
                            disabled={busyAction !== ''}
                            onClick={() => void markItemReady(item.id)}
                          >
                            {busyAction === item.id ? 'Saving…' : 'Mark ready'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="kitchen-ticket-actions">
                  {ticket.status === 'queued' && (
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={busyAction !== ''}
                      onClick={() => void changeTicketStatus(ticket, 'accepted')}
                    >
                      {busyAction === ticket.id ? 'Saving…' : 'Accept ticket'}
                    </button>
                  )}
                  {ticket.status === 'accepted' && (
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={busyAction !== ''}
                      onClick={() => void changeTicketStatus(ticket, 'preparing')}
                    >
                      {busyAction === ticket.id ? 'Saving…' : 'Start preparing'}
                    </button>
                  )}
                  {ticket.status === 'preparing' && (
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={busyAction !== ''}
                      onClick={() => void changeTicketStatus(ticket, 'ready')}
                    >
                      {busyAction === ticket.id ? 'Saving…' : 'Mark entire ticket ready'}
                    </button>
                  )}
                </div>

                <details className="kitchen-history">
                  <summary>Ticket history ({ticket.status_history.length})</summary>
                  {ticket.status_history.length === 0 ? <p className="muted">No status changes recorded.</p> : (
                    <ol>
                      {ticket.status_history.map((entry, index) => (
                        <li key={`${entry.createdAt}-${index}`}>
                          <strong>{entry.previousStatus ? `${statusLabel(entry.previousStatus)} → ` : ''}
                            {statusLabel(entry.newStatus)}</strong>
                          <span>{displayTime(entry.createdAt)}</span>
                          {entry.note && <small>{entry.note}</small>}
                        </li>
                      ))}
                    </ol>
                  )}
                </details>
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}
