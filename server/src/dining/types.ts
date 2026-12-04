import type { AuthenticatedStaff } from '../auth/types.js'

export type DiningErrorStatus = 400 | 403 | 404 | 409

export class DiningError extends Error {
  constructor(message: string, readonly statusCode: DiningErrorStatus) {
    super(message)
    this.name = 'DiningError'
  }
}

export type TableInput = {
  tableNumber: number
  label: string
  seats: number
  isActive: boolean
}

export type TableUpdate = Partial<TableInput>

export type OrderModifierSelection = {
  groupId: string
  modifierIds: string[]
}

export type OrderLineInput = {
  menuItemId: string
  quantity: number
  note?: string
  variantId?: string
  modifierSelections: OrderModifierSelection[]
}

export type SubmitOrderInput = {
  guestSessionId: string
  idempotencyKey: string
  items: OrderLineInput[]
}

export type OrderResult = {
  id: string
  orderNumber: string
  status: string
  subtotal: number
  taxTotal: number
  total: number
  duplicate: boolean
}

export type KotStatus = 'accepted' | 'preparing' | 'ready'
export type KitchenTicketStatus = 'queued' | KotStatus

export type WaiterReadyNotification = {
  id: string
  hotelId: string
  waiterStaffId: string
  orderId: string
  orderNumber: string
  guestSessionId: string
  tableId: string
  tableNumber: number
  createdAt: string
}

export interface DiningStore {
  listTables(restaurantId: string): Promise<unknown[]>
  createTable(restaurantId: string, input: TableInput): Promise<unknown>
  updateTable(restaurantId: string, tableId: string, input: TableUpdate): Promise<unknown | null>
  listGuestSessions(restaurantId: string, tableId: string, actor: AuthenticatedStaff): Promise<unknown[]>
  createGuestSession(restaurantId: string, tableId: string, actor: AuthenticatedStaff, guestLabel: string): Promise<unknown>
  listGuestSessionOrders(restaurantId: string, guestSessionId: string, actor: AuthenticatedStaff): Promise<unknown[]>
  submitOrder(restaurantId: string, actor: AuthenticatedStaff, input: SubmitOrderInput): Promise<OrderResult>
  listKitchenTickets(restaurantId: string, status?: KitchenTicketStatus): Promise<unknown[]>
  updateKotStatus(restaurantId: string, ticketId: string, actor: AuthenticatedStaff, status: KotStatus, note: string): Promise<unknown | null>
  updateKotItemReady(restaurantId: string, itemId: string, actor: AuthenticatedStaff, note: string): Promise<unknown | null>
  serveOrder(restaurantId: string, orderId: string, actor: AuthenticatedStaff): Promise<unknown | null>
  listWaiterReadyNotifications(restaurantId: string, staffId: string): Promise<unknown[]>
  markWaiterNotificationRead(restaurantId: string, staffId: string, notificationId: string): Promise<unknown | null>
}
