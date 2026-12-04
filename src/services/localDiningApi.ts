import type { ServiceResult } from './contracts'

export type LocalStaffRole = 'owner' | 'cashier' | 'waiter' | 'kitchen'

export type LocalStaffSession = {
  staffId: string
  hotelId: string
  name: string
  username: string
  role: LocalStaffRole
  sessionId: string
  expiresAt: string
}

export type LocalTable = {
  id: string
  table_number: number
  label: string
  seats: number
  is_active: boolean
  active_guest_session_count: number
}

export type LocalGuestSession = {
  id: string
  table_id: string
  guest_label: string
  status: 'open' | 'closed' | 'cancelled'
  opened_by_staff_id: string
  opened_at: string
  closed_at: string | null
  bill_id: string
  bill_number: string
  bill_status: 'open' | 'settled' | 'void'
  subtotal: number | string
  tax_total: number | string
  total: number | string
}

export type CreatedLocalGuestSession = {
  id: string
  tableId: string
  guestLabel: string
  status: 'open'
  openedByStaffId: string
  openedAt: string
  bill: {
    id: string
    billNumber: string
    status: 'open'
    subtotal: number
    taxTotal: number
    total: number
  }
}

export type LocalMenuItem = {
  id: string
  restaurant_id: string
  category_id: string | null
  name: string
  name_ta: string
  description: string
  base_price: number | string
  image_url: string
  food_type: 'veg' | 'non-veg' | 'egg'
  is_available: boolean
  tax_percent: number | string
}

export type LocalOrderItem = {
  id: string
  menuItemId: string | null
  name: string
  nameTa: string
  note: string
  quantity: number
  unitPrice: number | string
  totalPrice: number | string
}

export type LocalDiningOrder = {
  id: string
  order_number: string
  status: 'submitted' | 'preparing' | 'ready' | 'served' | 'cancelled'
  subtotal: number | string
  tax_total: number | string
  total: number | string
  created_at: string
  items: LocalOrderItem[]
}

export type KitchenTicketStatus = 'queued' | 'accepted' | 'preparing' | 'ready' | 'cancelled'

export type LocalKotHistoryEntry = {
  previousStatus: string | null
  newStatus: string
  note: string
  createdAt: string
}

export type LocalKotItem = {
  id: string
  name: string
  nameTa: string
  quantity: number
  status: KitchenTicketStatus
  note: string
  kitchenStation: string
  variant: Record<string, unknown> | null
  modifiers: Array<Record<string, unknown>>
  history: LocalKotHistoryEntry[]
}

export type LocalKotTicket = {
  id: string
  kot_number: number | string
  status: KitchenTicketStatus
  created_at: string
  order_id: string
  order_number: number | string
  guest_session_id: string
  guest_label: string
  waiter_name: string
  table_number: number
  items: LocalKotItem[]
  status_history: LocalKotHistoryEntry[]
}

export type KotStatusUpdateResult = {
  id: string
  kot_number: number | string
  order_id: string
  status: Exclude<KitchenTicketStatus, 'cancelled'>
  created_at: string
  updated_at: string
}

export type KotItemReadyResult = {
  id: string
  status: 'ready'
  ticketStatus: 'preparing' | 'ready'
}

export type ServedLocalOrder = {
  id: string
  order_number: string
  status: 'served'
  updated_at: string
}

export type WaiterReadyNotification = {
  id: string
  orderId: string
  orderNumber: string
  guestSessionId: string
  tableId: string
  tableNumber: number
  createdAt: string
  readAt?: string | null
}

export type SubmittedLocalOrder = {
  id: string
  orderNumber: string
  status: LocalDiningOrder['status']
  subtotal: number
  taxTotal: number
  total: number
  duplicate: boolean
}

export type WaiterOrderLineInput = {
  menuItemId: string
  quantity: number
  note: string
  modifierSelections: Array<{ groupId: string; modifierIds: string[] }>
}

export interface LocalDiningApiService {
  login(username: string, password: string): Promise<ServiceResult<{ token: string; session: LocalStaffSession }>>
  verifySession(token: string): Promise<ServiceResult<LocalStaffSession>>
  logout(token: string): Promise<ServiceResult<null>>
  listTables(token: string): Promise<ServiceResult<LocalTable[]>>
  listMenuItems(restaurantId: string): Promise<ServiceResult<LocalMenuItem[]>>
  listGuestSessions(token: string, tableId: string): Promise<ServiceResult<LocalGuestSession[]>>
  createGuestSession(token: string, tableId: string, guestLabel: string): Promise<ServiceResult<CreatedLocalGuestSession>>
  listGuestSessionOrders(token: string, sessionId: string): Promise<ServiceResult<LocalDiningOrder[]>>
  submitOrder(
    token: string,
    sessionId: string,
    idempotencyKey: string,
    items: WaiterOrderLineInput[]
  ): Promise<ServiceResult<SubmittedLocalOrder>>
  listKitchenTickets(token: string): Promise<ServiceResult<LocalKotTicket[]>>
  updateKotStatus(
    token: string,
    ticketId: string,
    status: Exclude<KitchenTicketStatus, 'queued' | 'cancelled'>,
    note?: string
  ): Promise<ServiceResult<KotStatusUpdateResult>>
  markKotItemReady(token: string, itemId: string, note?: string): Promise<ServiceResult<KotItemReadyResult>>
  listWaiterReadyNotifications(token: string): Promise<ServiceResult<WaiterReadyNotification[]>>
  markWaiterNotificationRead(token: string, notificationId: string): Promise<ServiceResult<WaiterReadyNotification>>
  serveOrder(token: string, orderId: string): Promise<ServiceResult<ServedLocalOrder>>
  subscribeWaiterReadyNotifications(
    token: string,
    onNotification: (notification: WaiterReadyNotification) => void,
    onError: (message: string) => void,
    onConnected: () => void
  ): () => void
  subscribeKitchenUpdates(
    token: string,
    onUpdate: () => void,
    onError: (message: string) => void,
    onConnected: () => void
  ): () => void
}

const configuredApiUrl = (import.meta.env.VITE_LOCAL_API_URL as string | undefined)?.replace(/\/$/, '')
const localApiUrl = configuredApiUrl
  ?? `${window.location.protocol}//${window.location.hostname}:3001`

async function request<T>(path: string, token?: string, init?: RequestInit): Promise<ServiceResult<T>> {
  try {
    const headers = new Headers(init?.headers)
    if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    if (token) headers.set('Authorization', `Bearer ${token}`)

    const response = await fetch(`${localApiUrl}${path}`, { ...init, headers })
    if (response.status === 204) return { data: null as T, error: null }
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const error = typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
        ? body.error
        : 'Request failed'
      return { data: null, error }
    }
    return { data: body as T, error: null }
  } catch {
    return { data: null, error: 'Local API is unavailable' }
  }
}

async function unwrapped<T>(path: string, key: string, token: string, init?: RequestInit): Promise<ServiceResult<T>> {
  const result = await request<Record<string, T>>(path, token, init)
  if (result.error !== null) return result
  return { data: result.data[key], error: null }
}

function subscribeToSse<T>(
  path: string,
  token: string,
  onEvent: (event: T) => void,
  onError: (message: string) => void,
  onConnected: () => void
): () => void {
  const controller = new AbortController()
  const wait = () => new Promise<void>((resolve) => window.setTimeout(resolve, 2000))

  async function connect() {
    while (!controller.signal.aborted) {
      try {
        const response = await fetch(`${localApiUrl}${path}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        })
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            onError(response.status === 401 ? 'Staff session expired.' : 'Live update access was denied.')
            return
          }
          onError('Live updates are temporarily unavailable.')
          await wait()
          continue
        }
        if (!response.body) {
          onError('This browser does not support live updates.')
          return
        }
        onConnected()

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        while (!controller.signal.aborted) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
          const events = buffer.split('\n\n')
          buffer = events.pop() ?? ''
          for (const event of events) {
            const data = event.split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trim())
              .join('\n')
            if (!data) continue
            try {
              onEvent(JSON.parse(data) as T)
            } catch {
              onError('A live update could not be read.')
            }
          }
        }
        if (!controller.signal.aborted) {
          onError('Live updates disconnected; reconnecting.')
          await wait()
        }
      } catch {
        if (controller.signal.aborted) return
        onError('Live updates are temporarily disconnected; reconnecting.')
        await wait()
      }
    }
  }

  void connect()
  return () => controller.abort()
}

export function createLocalDiningApiService(): LocalDiningApiService {
  return {
    login: (username, password) =>
      request<{ token: string; session: LocalStaffSession }>('/api/auth/login', undefined, {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      }),
    verifySession: async (token) => {
      const result = await request<{ session: LocalStaffSession }>('/api/auth/session', token)
      return result.error !== null ? result : { data: result.data.session, error: null }
    },
    logout: (token) =>
      request<null>('/api/auth/logout', token, { method: 'POST' }),
    listTables: async (token) => {
      const result = await request<{ tables: LocalTable[] }>('/api/local/tables', token)
      return result.error !== null ? result : { data: result.data.tables, error: null }
    },
    listMenuItems: async (restaurantId) => {
      const result = await request<{ items: LocalMenuItem[] }>(
        `/api/restaurants/${encodeURIComponent(restaurantId)}/menu/items`
      )
      return result.error !== null ? result : { data: result.data.items, error: null }
    },
    listGuestSessions: async (token, tableId) => {
      const result = await request<{ guestSessions: LocalGuestSession[] }>(
        `/api/local/tables/${encodeURIComponent(tableId)}/guest-sessions`,
        token
      )
      return result.error !== null ? result : { data: result.data.guestSessions, error: null }
    },
    createGuestSession: (token, tableId, guestLabel) =>
      unwrapped<CreatedLocalGuestSession>(
        `/api/local/tables/${encodeURIComponent(tableId)}/guest-sessions`,
        'guestSession',
        token,
        { method: 'POST', body: JSON.stringify({ guestLabel }) }
      ),
    listGuestSessionOrders: async (token, sessionId) => {
      const result = await request<{ orders: LocalDiningOrder[] }>(
        `/api/local/guest-sessions/${encodeURIComponent(sessionId)}/orders`,
        token
      )
      return result.error !== null ? result : { data: result.data.orders, error: null }
    },
    submitOrder: async (token, sessionId, idempotencyKey, items) => {
      const result = await request<{ order: SubmittedLocalOrder }>(
        `/api/local/guest-sessions/${encodeURIComponent(sessionId)}/orders`,
        token,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify({ items }),
        }
      )
      return result.error !== null ? result : { data: result.data.order, error: null }
    },
    listKitchenTickets: async (token) => {
      const result = await request<{ tickets: LocalKotTicket[] }>('/api/local/kots', token)
      return result.error !== null ? result : { data: result.data.tickets, error: null }
    },
    updateKotStatus: async (token, ticketId, status, note = '') => {
      const result = await request<{ ticket: KotStatusUpdateResult }>(
        `/api/local/kots/${encodeURIComponent(ticketId)}/status`,
        token,
        { method: 'PATCH', body: JSON.stringify({ status, note }) }
      )
      return result.error !== null ? result : { data: result.data.ticket, error: null }
    },
    markKotItemReady: async (token, itemId, note = '') => {
      const result = await request<{ item: KotItemReadyResult }>(
        `/api/local/kot-items/${encodeURIComponent(itemId)}/ready`,
        token,
        { method: 'PATCH', body: JSON.stringify({ note }) }
      )
      return result.error !== null ? result : { data: result.data.item, error: null }
    },
    listWaiterReadyNotifications: async (token) => {
      const result = await request<{ notifications: WaiterReadyNotification[] }>(
        '/api/local/waiter/notifications',
        token
      )
      return result.error !== null ? result : { data: result.data.notifications, error: null }
    },
    markWaiterNotificationRead: async (token, notificationId) => {
      const result = await request<{ notification: WaiterReadyNotification }>(
        `/api/local/waiter/notifications/${encodeURIComponent(notificationId)}/read`,
        token,
        { method: 'PATCH', body: JSON.stringify({}) }
      )
      return result.error !== null ? result : { data: result.data.notification, error: null }
    },
    serveOrder: async (token, orderId) => {
      const result = await request<{ order: ServedLocalOrder }>(
        `/api/local/orders/${encodeURIComponent(orderId)}/serve`,
        token,
        { method: 'POST' }
      )
      return result.error !== null ? result : { data: result.data.order, error: null }
    },
    subscribeWaiterReadyNotifications: (token, onNotification, onError, onConnected) => {
      return subscribeToSse<WaiterReadyNotification>(
        '/api/local/waiter/notifications/stream',
        token,
        onNotification,
        onError,
        onConnected
      )
    },
    subscribeKitchenUpdates: (token, onUpdate, onError, onConnected) =>
      subscribeToSse<Record<string, never>>('/api/local/kots/stream', token, onUpdate, onError, onConnected),
  }
}

export const localDiningApi = createLocalDiningApiService()
