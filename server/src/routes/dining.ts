import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { requireRoles } from '../auth/middleware.js'
import type { AuthService } from '../auth/authService.js'
import { DiningError, type DiningStore } from '../dining/types.js'
import { WaiterNotificationHub } from '../dining/notificationHub.js'

const uuid = z.string().uuid()

const tableCreateSchema = z.object({
  tableNumber: z.number().int().min(1).max(15),
  label: z.string().trim().min(1).max(80),
  seats: z.number().int().min(1).max(50).default(2),
  isActive: z.boolean().default(true),
})

const tableUpdateSchema = z.object({
  tableNumber: z.number().int().min(1).max(15).optional(),
  label: z.string().trim().min(1).max(80).optional(),
  seats: z.number().int().min(1).max(50).optional(),
  isActive: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required')

const orderSchema = z.object({
  items: z.array(z.object({
    menuItemId: uuid,
    quantity: z.number().int().min(1).max(999),
    note: z.string().trim().max(500).default(''),
    variantId: uuid.optional(),
    modifierSelections: z.array(z.object({
      groupId: uuid,
      modifierIds: z.array(uuid).max(50),
    })).max(50).default([]),
  })).min(1).max(100),
})

function staffFromRequest(request: FastifyRequest) {
  if (!request.authStaff) throw new Error('Authenticated staff identity is missing')
  return request.authStaff
}

async function handleDiningError<T>(
  reply: FastifyReply,
  action: () => Promise<T>
) {
  try {
    return await action()
  } catch (error) {
    if (error instanceof DiningError) {
      return reply.code(error.statusCode).send({ error: error.message })
    }
    throw error
  }
}

export function registerDiningRoutes(
  app: FastifyInstance,
  authService: AuthService,
  store: DiningStore,
  notificationHub: WaiterNotificationHub
): void {
  const tableReaders = requireRoles(authService, ['owner', 'waiter', 'cashier'])
  const tableWriters = requireRoles(authService, ['owner'])
  const sessionReaders = requireRoles(authService, ['owner', 'waiter', 'cashier'])
  const sessionWriters = requireRoles(authService, ['owner', 'waiter'])
  const orderWriters = requireRoles(authService, ['owner', 'waiter'])
  const orderReaders = requireRoles(authService, ['owner', 'waiter', 'cashier'])
  const kitchenUsers = requireRoles(authService, ['owner', 'kitchen'])
  const waiterUsers = requireRoles(authService, ['waiter'])
  const servers = requireRoles(authService, ['owner', 'waiter'])

  app.get('/api/local/tables', { preHandler: tableReaders }, async (request, reply) => {
    const staff = staffFromRequest(request)
    return handleDiningError(reply, async () => reply.send({
      tables: await store.listTables(staff.hotelId),
    }))
  })

  app.post('/api/local/tables', { preHandler: tableWriters }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const body = tableCreateSchema.parse(request.body)
    return handleDiningError(reply, async () => reply.code(201).send({
      table: await store.createTable(staff.hotelId, body),
    }))
  })

  app.patch('/api/local/tables/:tableId', { preHandler: tableWriters }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const params = z.object({ tableId: uuid }).parse(request.params)
    const body = tableUpdateSchema.parse(request.body)
    return handleDiningError(reply, async () => {
      const table = await store.updateTable(staff.hotelId, params.tableId, body)
      if (!table) return reply.code(404).send({ error: 'Table was not found in this hotel' })
      return reply.send({ table })
    })
  })

  app.get('/api/local/tables/:tableId/guest-sessions', {
    preHandler: sessionReaders,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const params = z.object({ tableId: uuid }).parse(request.params)
    return handleDiningError(reply, async () => reply.send({
      guestSessions: await store.listGuestSessions(staff.hotelId, params.tableId, staff),
    }))
  })

  app.post('/api/local/tables/:tableId/guest-sessions', {
    preHandler: sessionWriters,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const params = z.object({ tableId: uuid }).parse(request.params)
    const body = z.object({
      guestLabel: z.string().trim().max(120).default(''),
    }).parse(request.body)
    return handleDiningError(reply, async () => reply.code(201).send({
      guestSession: await store.createGuestSession(staff.hotelId, params.tableId, staff, body.guestLabel),
    }))
  })

  app.post('/api/local/guest-sessions/:sessionId/orders', {
    preHandler: orderWriters,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const params = z.object({ sessionId: uuid }).parse(request.params)
    const idempotencyKey = uuid.parse(request.headers['idempotency-key'])
    const body = orderSchema.parse(request.body)
    return handleDiningError(reply, async () => {
      const order = await store.submitOrder(staff.hotelId, staff, {
        guestSessionId: params.sessionId,
        idempotencyKey,
        items: body.items,
      })
      return reply.code(order.duplicate ? 200 : 201).send({ order })
    })
  })

  app.get('/api/local/guest-sessions/:sessionId/orders', {
    preHandler: orderReaders,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const params = z.object({ sessionId: uuid }).parse(request.params)
    return handleDiningError(reply, async () => reply.send({
      orders: await store.listGuestSessionOrders(staff.hotelId, params.sessionId, staff),
    }))
  })

  app.get('/api/local/kots', {
    preHandler: kitchenUsers,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const query = z.object({
      status: z.enum(['queued', 'accepted', 'preparing', 'ready']).optional(),
    }).parse(request.query)
    return handleDiningError(reply, async () => reply.send({
      tickets: await store.listKitchenTickets(staff.hotelId, query.status),
    }))
  })

  app.get('/api/local/kots/stream', {
    preHandler: kitchenUsers,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    reply.raw.write('retry: 3000\n\n')

    const unsubscribe = notificationHub.subscribeKitchen(staff.hotelId, () => {
      if (!reply.raw.destroyed) reply.raw.write('event: update\ndata: {}\n\n')
    })
    reply.raw.write('event: sync\ndata: {}\n\n')
    const heartbeat = setInterval(() => {
      if (!reply.raw.destroyed) reply.raw.write(': keep-alive\n\n')
    }, 25_000)
    reply.raw.on('close', () => {
      clearInterval(heartbeat)
      unsubscribe()
    })
  })

  app.patch('/api/local/kots/:ticketId/status', {
    preHandler: kitchenUsers,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const params = z.object({ ticketId: uuid }).parse(request.params)
    const body = z.object({
      status: z.enum(['accepted', 'preparing', 'ready']),
      note: z.string().trim().max(300).default(''),
    }).parse(request.body)
    return handleDiningError(reply, async () => {
      const ticket = await store.updateKotStatus(
        staff.hotelId,
        params.ticketId,
        staff,
        body.status,
        body.note
      )
      if (!ticket) return reply.code(404).send({ error: 'KOT was not found in this hotel' })
      return reply.send({ ticket })
    })
  })

  app.patch('/api/local/kot-items/:itemId/ready', {
    preHandler: kitchenUsers,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const params = z.object({ itemId: uuid }).parse(request.params)
    const body = z.object({ note: z.string().trim().max(300).default('') }).parse(request.body ?? {})
    return handleDiningError(reply, async () => {
      const item = await store.updateKotItemReady(staff.hotelId, params.itemId, staff, body.note)
      if (!item) return reply.code(404).send({ error: 'KOT item was not found in this hotel' })
      return reply.send({ item })
    })
  })

  app.get('/api/local/waiter/notifications', {
    preHandler: waiterUsers,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    return handleDiningError(reply, async () => reply.send({
      notifications: await store.listWaiterReadyNotifications(staff.hotelId, staff.staffId),
    }))
  })

  app.patch('/api/local/waiter/notifications/:notificationId/read', {
    preHandler: waiterUsers,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const params = z.object({ notificationId: uuid }).parse(request.params)
    return handleDiningError(reply, async () => {
      const notification = await store.markWaiterNotificationRead(
        staff.hotelId,
        staff.staffId,
        params.notificationId
      )
      if (!notification) return reply.code(404).send({ error: 'Notification was not found' })
      return reply.send({ notification })
    })
  })

  app.get('/api/local/waiter/notifications/stream', {
    preHandler: waiterUsers,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    reply.raw.write('retry: 3000\n\n')

    const unsubscribe = notificationHub.subscribe(staff.hotelId, staff.staffId, (notification) => {
      if (!reply.raw.destroyed) {
        reply.raw.write(`event: ready\ndata: ${JSON.stringify(notification)}\n\n`)
      }
    })
    reply.raw.write('event: sync\ndata: {}\n\n')
    const heartbeat = setInterval(() => {
      if (!reply.raw.destroyed) reply.raw.write(': keep-alive\n\n')
    }, 25_000)
    reply.raw.on('close', () => {
      clearInterval(heartbeat)
      unsubscribe()
    })
  })

  app.post('/api/local/orders/:orderId/serve', {
    preHandler: servers,
  }, async (request, reply) => {
    const staff = staffFromRequest(request)
    const params = z.object({ orderId: uuid }).parse(request.params)
    return handleDiningError(reply, async () => {
      const order = await store.serveOrder(staff.hotelId, params.orderId, staff)
      if (!order) return reply.code(404).send({ error: 'Order was not found in this hotel' })
      return reply.send({ order })
    })
  })
}
