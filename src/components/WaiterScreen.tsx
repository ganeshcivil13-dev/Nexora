import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { localDiningApi } from '../services/localDiningApi'
import type { LocalDiningOrder, LocalGuestSession, LocalMenuItem, LocalTable, WaiterOrderLineInput, WaiterReadyNotification } from '../services/localDiningApi'
import { useLocalStaffAuth } from '../lib/localStaffAuth'

type CartLine = {
  menuItemId: string
  quantity: number
  note: string
}

function money(value: number | string): string {
  const amount = Number(value)
  return Number.isFinite(amount) ? amount.toFixed(2) : '0.00'
}

export default function WaiterScreen() {
  const { session, token, signOut } = useLocalStaffAuth()
  const [tables, setTables] = useState<LocalTable[]>([])
  const [menuItems, setMenuItems] = useState<LocalMenuItem[]>([])
  const [selectedTableId, setSelectedTableId] = useState('')
  const [guestSessions, setGuestSessions] = useState<LocalGuestSession[]>([])
  const [selectedSessionId, setSelectedSessionId] = useState('')
  const [orders, setOrders] = useState<LocalDiningOrder[]>([])
  const [readyNotifications, setReadyNotifications] = useState<WaiterReadyNotification[]>([])
  const [tableLoadFailed, setTableLoadFailed] = useState(false)
  const [cart, setCart] = useState<CartLine[]>([])
  const [guestLabel, setGuestLabel] = useState('')
  const [loading, setLoading] = useState(true)
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [creatingSession, setCreatingSession] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [lastOrderNumber, setLastOrderNumber] = useState('')
  const [notificationMessage, setNotificationMessage] = useState('')
  const [servingOrderId, setServingOrderId] = useState('')
  const [search, setSearch] = useState('')
  const pendingSubmission = useRef<{ fingerprint: string; key: string } | null>(null)
  const submittingRef = useRef(false)
  const guestSessionRequest = useRef(0)
  const orderRequest = useRef(0)

  const selectedTable = tables.find((table) => table.id === selectedTableId) ?? null
  const selectedSession = guestSessions.find((guestSession) => guestSession.id === selectedSessionId) ?? null
  const openSessions = useMemo(
    () => guestSessions.filter((guestSession) => guestSession.status === 'open' && guestSession.bill_status === 'open'),
    [guestSessions]
  )
  const filteredMenuItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return menuItems.filter((item) => !query
      || item.name.toLocaleLowerCase().includes(query)
      || item.name_ta.toLocaleLowerCase().includes(query)
      || item.description.toLocaleLowerCase().includes(query))
  }, [menuItems, search])

  const refreshTablesAndMenu = useCallback(async () => {
    if (!token || !session) return
    setLoading(true)
    setError('')
    const [tableResult, menuResult] = await Promise.all([
      localDiningApi.listTables(token),
      localDiningApi.listMenuItems(session.hotelId),
    ])
    if (tableResult.error !== null) {
      setTableLoadFailed(true)
      setError(`Could not load tables: ${tableResult.error}`)
    } else {
      setTableLoadFailed(false)
      setTables(tableResult.data)
    }
    if (menuResult.error !== null) {
      setError((current) => current || `Could not load menu: ${menuResult.error}`)
    } else {
      setMenuItems(menuResult.data)
    }
    setLoading(false)
  }, [session, token])

  useEffect(() => {
    void refreshTablesAndMenu()
  }, [refreshTablesAndMenu])

  const loadGuestSessions = useCallback(async (tableId: string) => {
    if (!token) return []
    const requestId = ++guestSessionRequest.current
    setSessionsLoading(true)
    setError('')
    const result = await localDiningApi.listGuestSessions(token, tableId)
    if (requestId !== guestSessionRequest.current) return null
    setSessionsLoading(false)
    if (result.error !== null) {
      setError(`Could not load guest sessions: ${result.error}`)
      return null
    }
    setGuestSessions(result.data)
    return result.data
  }, [token])

  const loadOrders = useCallback(async (guestSessionId: string) => {
    if (!token) return
    const requestId = ++orderRequest.current
    setOrdersLoading(true)
    const result = await localDiningApi.listGuestSessionOrders(token, guestSessionId)
    if (requestId !== orderRequest.current) return
    setOrdersLoading(false)
    if (result.error !== null) {
      setError(`Could not load guest orders: ${result.error}`)
      setOrders([])
      return
    }
    setOrders(result.data)
  }, [token])

  useEffect(() => {
    if (selectedSessionId) {
      void loadOrders(selectedSessionId)
    } else {
      orderRequest.current += 1
      setOrdersLoading(false)
      setOrders([])
    }
  }, [selectedSessionId, loadOrders])

  useEffect(() => {
    if (!token) return
    let active = true
    void localDiningApi.listWaiterReadyNotifications(token).then((result) => {
      if (!active) return
      if (result.error !== null) {
        setError(`Could not load ready notifications: ${result.error}`)
      } else {
        setReadyNotifications((current) => {
          const notifications = new Map<string, WaiterReadyNotification>()
          for (const notification of current) notifications.set(notification.id, notification)
          for (const notification of result.data) {
            const existing = notifications.get(notification.id)
            notifications.set(notification.id, existing?.readAt
              ? existing
              : notification)
          }
          return [...notifications.values()]
        })
      }
    })
    const unsubscribe = localDiningApi.subscribeWaiterReadyNotifications(
      token,
      (notification) => {
        if (!notification.id) {
          void localDiningApi.listWaiterReadyNotifications(token).then((result) => {
            if (active && result.error === null) {
              setReadyNotifications((current) => {
                const notifications = new Map<string, WaiterReadyNotification>()
                for (const item of current) notifications.set(item.id, item)
                for (const item of result.data) notifications.set(item.id, item)
                return [...notifications.values()]
              })
            }
          })
          return
        }
        setReadyNotifications((current) => current.some((item) => item.id === notification.id)
          ? current
          : [notification, ...current])
        setMessage(`Order #${notification.orderNumber} is ready at Table ${notification.tableNumber}.`)
        setError('')
        if (notification.guestSessionId === selectedSessionId) {
          void loadOrders(notification.guestSessionId)
        }
      },
      setNotificationMessage,
      () => setNotificationMessage('Live waiter notifications connected.')
    )
    return () => {
      active = false
      unsubscribe()
    }
  }, [loadOrders, selectedSessionId, token])

  async function selectTable(table: LocalTable) {
    setSelectedTableId(table.id)
    setSelectedSessionId('')
    setGuestSessions([])
    setOrders([])
    setCart([])
    setLastOrderNumber('')
    pendingSubmission.current = null
    setMessage('')
    setError('')
    await loadGuestSessions(table.id)
  }

  async function createGuestSession() {
    if (!token || !selectedTable || creatingSession) return
    setCreatingSession(true)
    setMessage('')
    setError('')
    const result = await localDiningApi.createGuestSession(token, selectedTable.id, guestLabel.trim())
    if (result.error !== null) {
      setCreatingSession(false)
      setError(`Could not create guest bill: ${result.error}`)
      return
    }
    setGuestLabel('')
    const refreshed = await loadGuestSessions(selectedTable.id)
    if (refreshed === null) {
      setCreatingSession(false)
      return
    }
    const updatedTables = await localDiningApi.listTables(token)
    if (updatedTables.error === null) setTables(updatedTables.data)
    else setError(`Guest bill created, but table status could not be refreshed: ${updatedTables.error}`)
    setSelectedSessionId(result.data.id)
    setMessage(`Separate guest bill #${result.data.bill.billNumber} is ready.`)
    setCreatingSession(false)
  }

  function addItem(item: LocalMenuItem) {
    if (!item.is_available) return
    setError('')
    setLastOrderNumber('')
    setMessage('')
    setCart((current) => {
      const existing = current.find((line) => line.menuItemId === item.id)
      if (!existing) return [...current, { menuItemId: item.id, quantity: 1, note: '' }]
      return current.map((line) => line.menuItemId === item.id
        ? { ...line, quantity: Math.min(999, line.quantity + 1) }
        : line)
    })
  }

  function updateCartLine(menuItemId: string, changes: Partial<Pick<CartLine, 'quantity' | 'note'>>) {
    setLastOrderNumber('')
    setMessage('')
    setCart((current) => current.map((line) => line.menuItemId === menuItemId
      ? { ...line, ...changes }
      : line))
    pendingSubmission.current = null
  }

  function removeCartLine(menuItemId: string) {
    setLastOrderNumber('')
    setMessage('')
    setCart((current) => current.filter((line) => line.menuItemId !== menuItemId))
    pendingSubmission.current = null
  }

  async function submitOrder() {
    if (!token || !session || !selectedSession || cart.length === 0 || submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    setError('')
    setMessage('')
    setLastOrderNumber('')

    const latestMenu = await localDiningApi.listMenuItems(session.hotelId)
    if (latestMenu.error !== null) {
      setError(`Could not verify menu availability: ${latestMenu.error}`)
      setSubmitting(false)
      submittingRef.current = false
      return
    }
    setMenuItems(latestMenu.data)
    const unavailable = cart.find((line) => !latestMenu.data.some((item) => item.id === line.menuItemId && item.is_available))
    if (unavailable) {
      setError('One or more selected items are now sold out. Remove them or refresh the menu.')
      setSubmitting(false)
      submittingRef.current = false
      return
    }

    const items: WaiterOrderLineInput[] = cart.map((line) => ({
      menuItemId: line.menuItemId,
      quantity: line.quantity,
      note: line.note.trim(),
      modifierSelections: [],
    }))
    const fingerprint = JSON.stringify({ sessionId: selectedSession.id, items })
    const key = pendingSubmission.current?.fingerprint === fingerprint
      ? pendingSubmission.current.key
      : crypto.randomUUID()
    pendingSubmission.current = { fingerprint, key }
    const result = await localDiningApi.submitOrder(token, selectedSession.id, key, items)

    if (result.error !== null) {
      setError(`Order was not confirmed: ${result.error}. You can retry safely without creating a duplicate.`)
      setSubmitting(false)
      submittingRef.current = false
      return
    }

    setLastOrderNumber(result.data.orderNumber)
    setMessage(result.data.duplicate
      ? `Order #${result.data.orderNumber} was already received.`
      : `Order #${result.data.orderNumber} was sent to the kitchen.`)
    setCart([])
    pendingSubmission.current = null
    await loadOrders(selectedSession.id)
    if (selectedTable) await loadGuestSessions(selectedTable.id)
    setSubmitting(false)
    submittingRef.current = false
  }

  async function handleSignOut() {
    const result = await signOut()
    if (result.error !== null) setError(`Signed out locally, but server logout failed: ${result.error}`)
  }

  async function openReadyNotification(notification: WaiterReadyNotification) {
    if (!token) return
    setSelectedTableId(notification.tableId)
    setSelectedSessionId('')
    setGuestSessions([])
    setOrders([])
    const sessions = await loadGuestSessions(notification.tableId)
    if (!sessions?.some((guestSession) => guestSession.id === notification.guestSessionId)) {
      setError('This guest bill is no longer available to your staff account.')
      return
    }
    setSelectedSessionId(notification.guestSessionId)
    if (!notification.readAt) {
      const readResult = await localDiningApi.markWaiterNotificationRead(token, notification.id)
      if (readResult.error !== null) {
        setError(`Notification opened, but could not mark it read: ${readResult.error}`)
      } else {
        setReadyNotifications((current) => current.map((item) => item.id === notification.id
          ? { ...item, readAt: readResult.data.readAt ?? new Date().toISOString() }
          : item))
      }
    }
  }

  async function serveOrder(order: LocalDiningOrder) {
    if (!token || servingOrderId) return
    setServingOrderId(order.id)
    setError('')
    const result = await localDiningApi.serveOrder(token, order.id)
    if (result.error !== null) {
      setError(`Could not confirm Order #${order.order_number} as served: ${result.error}`)
      setServingOrderId('')
      return
    }
    const matchingNotifications = readyNotifications.filter((item) => item.orderId === order.id && !item.readAt)
    const readResults = await Promise.all(matchingNotifications.map((item) =>
      localDiningApi.markWaiterNotificationRead(token, item.id)
    ))
    const failedRead = readResults.find((readResult) => readResult.error !== null)
    if (failedRead?.error) setError(`Order served, but notification acknowledgement failed: ${failedRead.error}`)
    else setMessage(`Order #${order.order_number} marked served.`)
    setReadyNotifications((current) => current.map((item) => item.orderId === order.id
      ? { ...item, readAt: item.readAt ?? new Date().toISOString() }
      : item))
    if (selectedSessionId) await loadOrders(selectedSessionId)
    if (selectedTable) await loadGuestSessions(selectedTable.id)
    setServingOrderId('')
  }

  const cartTotal = cart.reduce((total, line) => {
    const item = menuItems.find((candidate) => candidate.id === line.menuItemId)
    return total + (item ? Number(item.base_price) * line.quantity : 0)
  }, 0)
  const allCartItemsAvailable = cart.every((line) =>
    menuItems.some((item) => item.id === line.menuItemId && item.is_available)
  )

  if (!session || !token || session.role !== 'waiter') return null

  return (
    <main className="waiter-app">
      <header className="waiter-header">
        <div className="waiter-brand">
          <div className="brand-icon">N</div>
          <div><strong>NEXORA</strong><small>WAITER SERVICE</small></div>
        </div>
        <div className="waiter-user">
          <span>{session.name}</span>
          <button type="button" className="secondary-btn" onClick={() => void handleSignOut()}>Sign Out</button>
        </div>
      </header>

      <div className="waiter-content">
        <section className="waiter-section">
          <div className="waiter-section-heading">
            <div>
              <p className="waiter-eyebrow">TABLE SERVICE</p>
              <h1>Choose a table</h1>
              <p className="muted">Select a configured table, then open a separate guest bill or continue one of your active sessions.</p>
            </div>
            <button type="button" className="secondary-btn" onClick={() => void refreshTablesAndMenu()} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>

          <div className="waiter-table-grid">
            {Array.from({ length: 15 }, (_, index) => {
              const number = index + 1
              const table = tables.find((candidate) => candidate.table_number === number)
              const selected = table?.id === selectedTableId
              const status = tableLoadFailed ? 'Unavailable' : !table ? 'Not configured' : !table.is_active ? 'Disabled'
                : table.active_guest_session_count > 0 ? `Occupied · ${table.active_guest_session_count} active`
                  : 'Available'
              return (
                <button
                  type="button"
                  key={number}
                  className={`waiter-table-card ${selected ? 'selected' : ''} ${!table || !table.is_active ? 'unconfigured' : ''}`}
                  disabled={tableLoadFailed || !table || !table.is_active || loading || creatingSession || submitting}
                  aria-pressed={selected}
                  onClick={() => table && void selectTable(table)}
                >
                  <span className="waiter-table-number">{table?.label || `Table ${number}`}</span>
                  <span className="waiter-table-status">{status}</span>
                  {table && <small>{table.seats} seats</small>}
                </button>
              )
            })}
          </div>
        </section>

        {readyNotifications.some((notification) => !notification.readAt) && (
          <section className="waiter-section waiter-ready-notifications" aria-label="Ready orders">
            <div className="waiter-section-heading">
              <div>
                <p className="waiter-eyebrow">KITCHEN NOTIFICATIONS</p>
                <h2>Ready to serve</h2>
              </div>
            </div>
            {readyNotifications.filter((notification) => !notification.readAt).map((notification) => (
              <div className="waiter-ready-notification" key={notification.id}>
                <span>Order #{notification.orderNumber} · Table {notification.tableNumber}</span>
                <button type="button" className="secondary-btn" onClick={() => void openReadyNotification(notification)}>
                  View guest bill
                </button>
              </div>
            ))}
            {notificationMessage && <p className="muted" role="status">{notificationMessage}</p>}
          </section>
        )}

        {selectedTable && (
          <section className="waiter-section waiter-session-section">
            <div className="waiter-section-heading">
              <div>
                <p className="waiter-eyebrow">TABLE {selectedTable.table_number}</p>
                <h2>{selectedTable.label}</h2>
                <p className="muted">
                  {selectedTable.active_guest_session_count > 0
                    ? `${selectedTable.active_guest_session_count} active guest session(s) on this table.`
                    : 'No active guest sessions on this table.'}
                </p>
              </div>
            </div>

            {sessionsLoading ? <p className="muted">Loading guest bills…</p> : (
              <>
                <div className="waiter-session-list">
                  {openSessions.map((guestSession) => (
                    <button
                      type="button"
                      key={guestSession.id}
                      className={`waiter-session-card ${selectedSessionId === guestSession.id ? 'selected' : ''}`}
                      aria-pressed={selectedSessionId === guestSession.id}
                      disabled={creatingSession || submitting}
                      onClick={() => {
                        setSelectedSessionId(guestSession.id)
                        setError('')
                      }}
                    >
                      <span>{guestSession.guest_label || 'Guest bill'}</span>
                      <strong>Bill #{guestSession.bill_number}</strong>
                      <small>Total ₹{money(guestSession.total)}</small>
                    </button>
                  ))}
                  {openSessions.length === 0 && (
                    <p className="muted">No active guest bill owned by you on this table.</p>
                  )}
                </div>
                {selectedTable.active_guest_session_count > openSessions.length && (
                  <p className="waiter-private-note">Other waiters’ guest bills stay private. You can create a separate bill on this occupied table.</p>
                )}
                <form className="waiter-new-session" onSubmit={(event) => { event.preventDefault(); void createGuestSession() }}>
                  <label>
                    Guest name or label <span className="muted">(optional)</span>
                    <input value={guestLabel} onChange={(event) => setGuestLabel(event.target.value)} maxLength={120} />
                  </label>
                  <button type="submit" className="primary-btn" disabled={creatingSession || submitting}>
                    {creatingSession ? 'Creating bill…' : '＋ New Guest Bill'}
                  </button>
                </form>
              </>
            )}
          </section>
        )}

        {selectedSession && (
          <section className="waiter-workspace">
            <div className="waiter-menu-column">
              <div className="waiter-section-heading">
                <div>
                  <p className="waiter-eyebrow">BILL #{selectedSession.bill_number}</p>
                  <h2>Food menu</h2>
                  <p className="muted">Add items to this guest’s bill. Sold-out items cannot be submitted.</p>
                </div>
                <input
                  className="waiter-search"
                  aria-label="Search menu"
                  placeholder="Search menu"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>

              {loading && menuItems.length === 0 ? <p className="muted">Loading food menu…</p> : (
                <div className="waiter-food-grid">
                  {filteredMenuItems.map((item) => (
                    <article className={`waiter-food-card ${!item.is_available ? 'sold-out' : ''}`} key={item.id}>
                      {item.image_url
                        ? <img src={item.image_url} alt={item.name} loading="lazy" />
                        : <div className="waiter-food-placeholder" aria-hidden="true">🍽️</div>}
                      <div className="waiter-food-info">
                        <div className="waiter-food-title">
                          <h3>{item.name}</h3>
                          <span className={`waiter-food-type ${item.food_type}`}>{item.food_type === 'veg' ? 'Veg' : item.food_type === 'egg' ? 'Egg' : 'Non-Veg'}</span>
                        </div>
                        {item.name_ta && <p className="waiter-tamil-name">{item.name_ta}</p>}
                        {item.description && <p className="muted waiter-food-description">{item.description}</p>}
                        <div className="waiter-food-footer">
                          <strong>₹{money(item.base_price)}</strong>
                          <span className={item.is_available ? 'waiter-available' : 'waiter-soldout-label'}>
                            {item.is_available ? 'Available' : 'Sold Out'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="secondary-btn waiter-add-button"
                          disabled={!item.is_available || submitting}
                          onClick={() => addItem(item)}
                        >
                          Add to order
                        </button>
                      </div>
                    </article>
                  ))}
                  {filteredMenuItems.length === 0 && <p className="muted">No menu items match this search.</p>}
                  {!loading && menuItems.length === 0 && !error && <p className="muted">No menu items are configured for this hotel yet.</p>}
                </div>
              )}
            </div>

            <aside className="waiter-order-column">
              <section className="waiter-order-panel">
                <div className="waiter-section-heading">
                  <div>
                    <p className="waiter-eyebrow">GUEST BILL</p>
                    <h2>{selectedSession.guest_label || 'Guest order'}</h2>
                  </div>
                  <span className="waiter-bill-number">#{selectedSession.bill_number}</span>
                </div>
                <p className="waiter-bill-total">Current bill total <strong>₹{money(selectedSession.total)}</strong></p>

                <h3>New order</h3>
                {cart.length === 0 ? <p className="muted">Add food items from the menu.</p> : (
                  <div className="waiter-cart">
                    {cart.map((line) => {
                      const item = menuItems.find((candidate) => candidate.id === line.menuItemId)
                      if (!item) return null
                      return (
                        <div className="waiter-cart-line" key={line.menuItemId}>
                          <div className="waiter-cart-item">
                            <strong>{item.name}</strong>
                            <small>{item.name_ta}</small>
                            <span>₹{money(item.base_price)} each</span>
                          </div>
                          <div className="waiter-quantity" aria-label={`Quantity for ${item.name}`}>
                            <button type="button" aria-label={`Decrease ${item.name} quantity`} disabled={submitting || line.quantity <= 1} onClick={() => updateCartLine(item.id, { quantity: line.quantity - 1 })}>−</button>
                            <span>{line.quantity}</span>
                            <button type="button" aria-label={`Increase ${item.name} quantity`} disabled={submitting || line.quantity >= 999} onClick={() => updateCartLine(item.id, { quantity: line.quantity + 1 })}>＋</button>
                          </div>
                          <label className="waiter-note-label">
                            Item note
                            <input
                              value={line.note}
                              maxLength={500}
                              placeholder="e.g. no onions"
                              disabled={submitting}
                              onChange={(event) => updateCartLine(item.id, { note: event.target.value })}
                            />
                          </label>
                          <button type="button" className="waiter-remove-line" disabled={submitting} onClick={() => removeCartLine(item.id)}>Remove</button>
                        </div>
                      )
                    })}
                  </div>
                )}

                <div className="waiter-order-estimate">
                  <span>New items subtotal</span>
                  <strong>₹{money(cartTotal)}</strong>
                </div>
                {!allCartItemsAvailable && <p className="error-text">A selected item is sold out. Remove it before submitting.</p>}
                <button
                  type="button"
                  className="primary-btn waiter-submit"
                  disabled={submitting || cart.length === 0 || !allCartItemsAvailable}
                  onClick={() => void submitOrder()}
                >
                  {submitting ? 'Sending order…' : 'Submit order to kitchen'}
                </button>
                {lastOrderNumber && <p className="waiter-order-confirmation" role="status">{message}</p>}
              </section>

              <section className="waiter-order-panel waiter-existing-orders">
                <h3>Existing orders</h3>
                {ordersLoading ? <p className="muted">Loading orders…</p> : orders.length === 0 ? (
                  <p className="muted">No orders on this guest bill yet.</p>
                ) : (
                  orders.map((order) => (
                    <article className="waiter-existing-order" key={order.id}>
                      <div>
                        <strong>Order #{order.order_number}</strong>
                        <span className={`waiter-order-status ${order.status}`}>{order.status}</span>
                      </div>
                      {order.items.map((item) => (
                        <p key={item.id}>
                          {item.quantity} × {item.name}
                          {item.note && <small> · {item.note}</small>}
                        </p>
                      ))}
                      <strong>₹{money(order.total)}</strong>
                      {order.status === 'ready' && (
                        <button
                          type="button"
                          className="primary-btn waiter-served-button"
                          disabled={servingOrderId !== ''}
                          onClick={() => void serveOrder(order)}
                        >
                          {servingOrderId === order.id ? 'Confirming…' : 'Confirm served'}
                        </button>
                      )}
                    </article>
                  ))
                )}
                <div className="waiter-order-estimate waiter-grand-total">
                  <span>Guest bill total</span>
                  <strong>₹{money(selectedSession.total)}</strong>
                </div>
              </section>
            </aside>
          </section>
        )}

        {(message || error) && (
          <div className={error ? 'waiter-alert error-text' : 'waiter-alert message'} role={error ? 'alert' : 'status'}>
            {error || message}
          </div>
        )}
      </div>
    </main>
  )
}
