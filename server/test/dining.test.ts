import assert from 'node:assert/strict'
import { request as httpRequest } from 'node:http'
import type { IncomingMessage } from 'node:http'
import test from 'node:test'
import { AuthService, hashToken } from '../src/auth/authService.js'
import type { AuthStore, AuthenticatedStaff, CreatedSession, SessionRecord } from '../src/auth/types.js'
import { buildApp } from '../src/app.js'
import { WaiterNotificationHub } from '../src/dining/notificationHub.js'
import { canMarkKotItemReady, canTransitionKot, calculateOrderPriceSnapshot, hashOrderRequest, validateOrderModifierGroups } from '../src/dining/orderDomain.js'
import type { DiningStore, OrderResult, SubmitOrderInput, TableInput, TableUpdate } from '../src/dining/types.js'

const staffId = 'c0d0bb0c-ff6d-46aa-8c11-4cf761f4cb46'
const hotelId = '08b0f2a0-81d1-4667-8641-90dd5b50f85f'
const token = 'A'.repeat(43)
const identity: AuthenticatedStaff = {
  staffId,
  hotelId,
  name: 'Test Waiter',
  username: 'test.waiter',
  role: 'waiter',
  sessionId: '4a86f654-7c85-4da9-95da-79e112404b0f',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
}

function readSseUntil(response: IncomingMessage, marker: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let received = ''
    const timeout = setTimeout(() => {
      cleanup()
      reject(new Error(`Timed out waiting for SSE data containing "${marker}"`))
    }, 3000)
    const onData = (chunk: Buffer) => {
      received += chunk.toString()
      if (received.includes(marker)) {
        cleanup()
        resolve(received)
      }
    }
    const onError = (error: Error) => {
      cleanup()
      reject(error)
    }
    const onClose = () => {
      cleanup()
      reject(new Error('SSE response closed before the expected event'))
    }
    const cleanup = () => {
      clearTimeout(timeout)
      response.off('data', onData)
      response.off('error', onError)
      response.off('close', onClose)
    }

    response.on('data', onData)
    response.once('error', onError)
    response.once('close', onClose)
  })
}

class SessionAuthStore implements AuthStore {
  constructor(private readonly staff: AuthenticatedStaff = identity) {}
  async findActiveStaffByUsername() { return [] }
  async createSession(): Promise<CreatedSession> { throw new Error('Not used in this test') }
  async findActiveSession(tokenHash: string): Promise<SessionRecord | null> {
    return tokenHash === hashToken(token) ? this.staff : null
  }
  async revokeSession() {}
}

class TestDiningStore implements DiningStore {
  requestedHotelId = ''
  submittedInput: SubmitOrderInput | null = null

  async listTables(restaurantId: string) {
    this.requestedHotelId = restaurantId
    return [{ id: 'table-id', tableNumber: 1 }]
  }
  async createTable(_restaurantId: string, input: TableInput) { return input }
  async updateTable(_restaurantId: string, _tableId: string, _input: TableUpdate) { return null }
  async listGuestSessions() { return [] }
  async createGuestSession() { return {} }
  async listGuestSessionOrders() { return [] }
  async submitOrder(_restaurantId: string, _actor: AuthenticatedStaff, input: SubmitOrderInput): Promise<OrderResult> {
    this.requestedHotelId = _restaurantId
    this.submittedInput = input
    return { id: 'order-id', orderNumber: '1', status: 'submitted', subtotal: 0, taxTotal: 0, total: 0, duplicate: false }
  }
  async listKitchenTickets() { return [] }
  async updateKotStatus() { return null }
  async updateKotItemReady() { return null }
  async serveOrder() { return null }
  async listWaiterReadyNotifications(restaurantId: string) {
    this.requestedHotelId = restaurantId
    return []
  }
  async markWaiterNotificationRead() { return null }
}

test('order price snapshot uses server prices and calculates line tax', () => {
  assert.deepEqual(
    calculateOrderPriceSnapshot(
      100,
      { id: 'variant-id', nameTa: 'சிறியது', nameEn: 'Large', price: 150 },
      [{ id: 'modifier-id', nameTa: 'சீஸ்', nameEn: 'Cheese', additionalPrice: 20 }],
      2,
      10
    ),
    {
      baseUnitPrice: 150,
      modifiersUnitPrice: 20,
      finalUnitPrice: 170,
      finalTotalPrice: 340,
      taxPercent: 10,
      taxTotalPrice: 34,
    }
  )
})

test('required modifier selections and duplicate modifiers are rejected', () => {
  const groups = [{
    id: 'group-id',
    selectionType: 'multiple' as const,
    minimumSelections: 0,
    maximumSelections: 2,
    isRequired: true,
  }]
  assert.throws(() => validateOrderModifierGroups(groups, []), /Minimum modifier selections/)
  assert.throws(
    () => validateOrderModifierGroups(groups, [
      { groupId: 'group-id', modifierIds: ['modifier-id', 'modifier-id'] },
    ]),
    /Duplicate modifier selection/
  )
  assert.doesNotThrow(() => validateOrderModifierGroups(groups, [
    { groupId: 'group-id', modifierIds: ['modifier-id'] },
  ]))
})

test('idempotency request hash ignores modifier ordering but distinguishes changed orders', () => {
  const first = [{
    menuItemId: 'item-id',
    quantity: 2,
    modifierSelections: [
      { groupId: 'group-b', modifierIds: ['modifier-2', 'modifier-1'] },
      { groupId: 'group-a', modifierIds: ['modifier-3'] },
    ],
  }]
  const reordered = [{
    menuItemId: 'item-id',
    quantity: 2,
    modifierSelections: [
      { groupId: 'group-a', modifierIds: ['modifier-3'] },
      { groupId: 'group-b', modifierIds: ['modifier-1', 'modifier-2'] },
    ],
  }]
  assert.equal(hashOrderRequest(first, 'session-id'), hashOrderRequest(reordered, 'session-id'))
  assert.notEqual(hashOrderRequest(first, 'session-id'), hashOrderRequest([{ ...first[0], quantity: 3 }], 'session-id'))
  assert.notEqual(hashOrderRequest(first, 'session-id'), hashOrderRequest([{ ...first[0], note: 'No onions' }], 'session-id'))
})

test('KOT transitions require acceptance and cannot repeat a ready transition', () => {
  assert.equal(canTransitionKot('queued', 'accepted'), true)
  assert.equal(canTransitionKot('accepted', 'preparing'), true)
  assert.equal(canTransitionKot('preparing', 'ready'), true)
  assert.equal(canTransitionKot('queued', 'preparing'), false)
  assert.equal(canTransitionKot('queued', 'ready'), false)
  assert.equal(canTransitionKot('ready', 'ready'), false)
  assert.equal(canTransitionKot('ready', 'preparing'), false)
})

test('only a preparing item in a preparing KOT can be marked ready', () => {
  assert.equal(canMarkKotItemReady('preparing', 'preparing'), true)
  assert.equal(canMarkKotItemReady('accepted', 'preparing'), false)
  assert.equal(canMarkKotItemReady('preparing', 'ready'), false)
})

test('ready notifications are delivered only to the assigned waiter in the same hotel', () => {
  const hub = new WaiterNotificationHub()
  const assignedWaiterEvents: string[] = []
  const otherWaiterEvents: string[] = []
  hub.subscribe(hotelId, staffId, (event) => assignedWaiterEvents.push(event.id))
  hub.subscribe(hotelId, 'another-staff-id', (event) => otherWaiterEvents.push(event.id))
  hub.subscribe('another-hotel-id', staffId, (event) => otherWaiterEvents.push(event.id))

  hub.publish({
    id: 'ready-notification-id',
    hotelId,
    waiterStaffId: staffId,
    orderId: 'order-id',
    orderNumber: '24',
    guestSessionId: 'guest-session-id',
    tableId: 'table-id',
    tableNumber: 4,
    createdAt: new Date().toISOString(),
  })

  assert.deepEqual(assignedWaiterEvents, ['ready-notification-id'])
  assert.deepEqual(otherWaiterEvents, [])
})

test('dining routes scope queries to the authenticated hotel and restrict table management', async () => {
  const diningStore = new TestDiningStore()
  const app = buildApp({
    authService: new AuthService(new SessionAuthStore()),
    diningStore,
  })

  const listed = await app.inject({
    method: 'GET',
    url: '/api/local/tables?restaurantId=another-hotel',
    headers: { authorization: `Bearer ${token}` },
  })
  assert.equal(listed.statusCode, 200)
  assert.equal(diningStore.requestedHotelId, hotelId)

  const forbidden = await app.inject({
    method: 'POST',
    url: '/api/local/tables',
    headers: { authorization: `Bearer ${token}` },
    payload: { tableNumber: 1, label: 'Table 1', seats: 2 },
  })
  assert.equal(forbidden.statusCode, 403)
  await app.close()
})

test('authenticated waiter order route preserves item notes and idempotency key', async () => {
  const diningStore = new TestDiningStore()
  const app = buildApp({
    authService: new AuthService(new SessionAuthStore()),
    diningStore,
  })

  const idempotencyKey = '1cfd8bcb-4d85-49e3-983b-fb19df385e47'
  const response = await app.inject({
    method: 'POST',
    url: '/api/local/guest-sessions/6b3358ed-d675-4e56-9d87-a879e7c56ed2/orders',
    headers: {
      authorization: `Bearer ${token}`,
      'idempotency-key': idempotencyKey,
    },
    payload: {
      items: [{
        menuItemId: '29696b3c-7a8b-44c0-9cb2-4c0f233e8473',
        quantity: 2,
        note: 'No onions',
      }],
    },
  })

  assert.equal(response.statusCode, 201)
  assert.equal(diningStore.requestedHotelId, hotelId)
  assert.equal(diningStore.submittedInput?.idempotencyKey, idempotencyKey)
  assert.equal(diningStore.submittedInput?.items[0].note, 'No onions')
  await app.close()
})

test('Kitchen KOT routes reject waiters while ready notifications are waiter-only', async () => {
  const diningStore = new TestDiningStore()
  const app = buildApp({
    authService: new AuthService(new SessionAuthStore()),
    diningStore,
  })

  const forbidden = await app.inject({
    method: 'GET',
    url: '/api/local/kots',
    headers: { authorization: `Bearer ${token}` },
  })
  assert.equal(forbidden.statusCode, 403)

  const notifications = await app.inject({
    method: 'GET',
    url: '/api/local/waiter/notifications',
    headers: { authorization: `Bearer ${token}` },
  })
  assert.equal(notifications.statusCode, 200)
  assert.deepEqual(notifications.json(), { notifications: [] })
  assert.equal(diningStore.requestedHotelId, hotelId)

  await app.close()
})

test('authenticated waiter SSE stream delivers ready events and closes cleanly', async () => {
  const notificationHub = new WaiterNotificationHub()
  const app = buildApp({
    authService: new AuthService(new SessionAuthStore()),
    diningStore: new TestDiningStore(),
    notificationHub,
  })
  let request: ReturnType<typeof httpRequest> | null = null
  let response: IncomingMessage | null = null
  let requestErrorHandler: ((error: Error) => void) | null = null

  try {
    const address = await app.listen({ host: '127.0.0.1', port: 0 })
    const url = new URL(address)
    request = httpRequest({
      hostname: url.hostname,
      port: Number(url.port),
      path: '/api/local/waiter/notifications/stream',
      headers: { authorization: `Bearer ${token}` },
    })
    const responsePromise = new Promise<IncomingMessage>((resolve, reject) => {
      requestErrorHandler = reject
      request?.once('response', resolve)
      request?.once('error', reject)
    })
    request.end()

    response = await responsePromise
    const activeResponse = response
    assert.equal(activeResponse.statusCode, 200)
    assert.match(activeResponse.headers['content-type'] ?? '', /text\/event-stream/)
    assert.match(await readSseUntil(activeResponse, 'event: sync'), /event: sync/)

    const readyEvent = readSseUntil(activeResponse, 'ready-notification-id')
    notificationHub.publish({
      id: 'ready-notification-id',
      hotelId,
      waiterStaffId: staffId,
      orderId: 'order-id',
      orderNumber: '24',
      guestSessionId: 'guest-session-id',
      tableId: 'table-id',
      tableNumber: 4,
      createdAt: new Date().toISOString(),
    })
    const readyData = await readyEvent
    assert.match(readyData, /event: ready/)
    assert.match(readyData, /ready-notification-id/)
  } finally {
    if (response) {
      const activeResponse = response
      const closed = new Promise<void>((resolve) => {
        if (activeResponse.destroyed) resolve()
        else activeResponse.once('close', () => resolve())
      })
      if (request && requestErrorHandler) request.off('error', requestErrorHandler)
      request?.destroy()
      activeResponse.destroy()
      await closed
    } else {
      if (request && requestErrorHandler) request.off('error', requestErrorHandler)
      request?.destroy()
    }
    await app.close()
  }
})

test('Kitchen role can read tickets and update item readiness', async () => {
  const kitchenIdentity: AuthenticatedStaff = { ...identity, role: 'kitchen' }
  const diningStore = new TestDiningStore()
  const app = buildApp({
    authService: new AuthService(new SessionAuthStore(kitchenIdentity)),
    diningStore,
  })
  const headers = { authorization: `Bearer ${token}` }

  const tickets = await app.inject({ method: 'GET', url: '/api/local/kots', headers })
  assert.equal(tickets.statusCode, 200)

  const ready = await app.inject({
    method: 'PATCH',
    url: '/api/local/kot-items/29696b3c-7a8b-44c0-9cb2-4c0f233e8473/ready',
    headers,
    payload: {},
  })
  assert.equal(ready.statusCode, 404)

  const waiterNotifications = await app.inject({
    method: 'GET',
    url: '/api/local/waiter/notifications',
    headers,
  })
  assert.equal(waiterNotifications.statusCode, 403)
  await app.close()
})

test('Owner can review kitchen tickets but cannot subscribe as a waiter', async () => {
  const ownerIdentity: AuthenticatedStaff = { ...identity, role: 'owner' }
  const app = buildApp({
    authService: new AuthService(new SessionAuthStore(ownerIdentity)),
    diningStore: new TestDiningStore(),
  })
  const headers = { authorization: `Bearer ${token}` }

  const tickets = await app.inject({ method: 'GET', url: '/api/local/kots', headers })
  assert.equal(tickets.statusCode, 200)
  const notifications = await app.inject({
    method: 'GET',
    url: '/api/local/waiter/notifications',
    headers,
  })
  assert.equal(notifications.statusCode, 403)
  await app.close()
})
