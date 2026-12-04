import type { Pool, PoolClient } from 'pg'
import type { AuthenticatedStaff } from '../auth/types.js'
import { WaiterNotificationHub } from './notificationHub.js'
import { calculateOrderPriceSnapshot, canMarkKotItemReady, canTransitionKot, hashOrderRequest, validateOrderModifierGroups } from './orderDomain.js'
import { DiningError, type DiningStore, type KitchenTicketStatus, type KotStatus, type OrderLineInput, type OrderResult, type SubmitOrderInput, type TableInput, type TableUpdate, type WaiterReadyNotification } from './types.js'

type Queryable = Pick<PoolClient, 'query'>

async function inTransaction<T>(pool: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await action(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

function mapTableConflict(error: unknown): never {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
    throw new DiningError('A table with that number is already configured', 409)
  }
  throw error
}

async function loadOrderResult(
  queryable: Queryable,
  restaurantId: string,
  orderId: string,
  duplicate: boolean
): Promise<OrderResult> {
  const result = await queryable.query<{
    id: string
    order_number: string
    status: string
    subtotal: string
    tax_total: string
    total: string
  }>(
    `SELECT id, order_number, status, subtotal, tax_total, total
     FROM dining_orders
     WHERE restaurant_id = $1 AND id = $2`,
    [restaurantId, orderId]
  )
  const row = result.rows[0]
  if (!row) throw new DiningError('Order was not found in this hotel', 404)
  return {
    id: row.id,
    orderNumber: row.order_number,
    status: row.status,
    subtotal: Number(row.subtotal),
    taxTotal: Number(row.tax_total),
    total: Number(row.total),
    duplicate,
  }
}

async function insertReadyNotification(
  queryable: Queryable,
  restaurantId: string,
  ticketId: string,
  orderId: string
): Promise<WaiterReadyNotification | null> {
  const result = await queryable.query<WaiterReadyNotification>(
    `WITH inserted AS (
       INSERT INTO waiter_ready_notifications
         (restaurant_id, waiter_staff_id, order_id, kot_ticket_id)
       SELECT o.restaurant_id, o.waiter_staff_id, o.id, k.id
       FROM dining_orders o
       JOIN kitchen_kot_tickets k
         ON k.restaurant_id = o.restaurant_id AND k.order_id = o.id
       WHERE o.restaurant_id = $1 AND o.id = $2 AND k.id = $3
       ON CONFLICT (restaurant_id, kot_ticket_id) DO NOTHING
       RETURNING id, restaurant_id, waiter_staff_id, order_id, created_at
     )
     SELECT inserted.id,
            inserted.restaurant_id AS "hotelId",
            inserted.waiter_staff_id AS "waiterStaffId",
            inserted.order_id AS "orderId",
            o.order_number::text AS "orderNumber",
            o.guest_session_id AS "guestSessionId",
            o.table_id AS "tableId",
            t.table_number AS "tableNumber",
            inserted.created_at AS "createdAt"
     FROM inserted
     JOIN dining_orders o
       ON o.restaurant_id = inserted.restaurant_id AND o.id = inserted.order_id
     JOIN restaurant_tables t
       ON t.restaurant_id = o.restaurant_id AND t.id = o.table_id`,
    [restaurantId, orderId, ticketId]
  )
  return result.rows[0] ?? null
}

type PriceLine = {
  menuItemId: string
  quantity: number
  note: string
  itemName: string
  itemNameTa: string
  kitchenStation: string
  variantSnapshot: Record<string, unknown>
  modifierSnapshots: Array<Record<string, unknown>>
  price: ReturnType<typeof calculateOrderPriceSnapshot>
}

async function buildPriceLine(
  client: PoolClient,
  restaurantId: string,
  input: OrderLineInput
): Promise<PriceLine> {
  const itemResult = await client.query<{
    id: string
    name: string
    name_ta: string
    base_price: string
    tax_percent: string
    kitchen_station: string
  }>(
    `SELECT id, name, name_ta, base_price, tax_percent, kitchen_station
     FROM menu_items
     WHERE id = $1 AND restaurant_id = $2 AND is_available = true
     FOR SHARE`,
    [input.menuItemId, restaurantId]
  )
  const item = itemResult.rows[0]
  if (!item) throw new DiningError('A selected menu item is unavailable', 409)

  let variant: { id: string; nameTa: string; nameEn: string; price: number } | null = null
  if (input.variantId) {
    const result = await client.query<{
      id: string
      variant_name_ta: string
      variant_name_en: string
      price: string
    }>(
      `SELECT id, variant_name_ta, variant_name_en, price
       FROM menu_item_variants
       WHERE id = $1 AND menu_item_id = $2 AND is_available = true
       FOR SHARE`,
      [input.variantId, input.menuItemId]
    )
    const row = result.rows[0]
    if (!row) throw new DiningError('A selected portion is unavailable for this menu item', 409)
    variant = {
      id: row.id,
      nameTa: row.variant_name_ta,
      nameEn: row.variant_name_en,
      price: Number(row.price),
    }
  }

  const groupResult = await client.query<{
    id: string
    group_name_ta: string
    group_name_en: string
    selection_type: 'single' | 'multiple'
    minimum_selections: number
    maximum_selections: number
    is_required: boolean
  }>(
    `SELECT g.id, g.group_name_ta, g.group_name_en, g.selection_type,
            g.minimum_selections, g.maximum_selections, g.is_required
     FROM menu_item_modifier_assignments a
     JOIN menu_items mi ON mi.id = a.menu_item_id
     JOIN modifier_groups g ON g.id = a.modifier_group_id
     WHERE a.menu_item_id = $1
       AND mi.restaurant_id = $2
       AND g.restaurant_id = $2
       AND g.is_active = true
     FOR SHARE OF g`,
    [input.menuItemId, restaurantId]
  )
  const groups = groupResult.rows.map((row) => ({
    id: row.id,
    groupNameTa: row.group_name_ta,
    groupNameEn: row.group_name_en,
    selectionType: row.selection_type,
    minimumSelections: row.minimum_selections,
    maximumSelections: row.maximum_selections,
    isRequired: row.is_required,
  }))
  validateOrderModifierGroups(groups, input.modifierSelections)

  const requestedModifierIds = input.modifierSelections.flatMap((selection) => selection.modifierIds)
  const modifierRows = requestedModifierIds.length === 0
    ? []
    : (await client.query<{
        id: string
        modifier_group_id: string
        modifier_name_ta: string
        modifier_name_en: string
        additional_price: string
        group_name_ta: string
        group_name_en: string
      }>(
        `SELECT m.id, m.modifier_group_id, m.modifier_name_ta, m.modifier_name_en,
                m.additional_price, g.group_name_ta, g.group_name_en
         FROM menu_item_modifiers m
         JOIN modifier_groups g ON g.id = m.modifier_group_id
         WHERE g.restaurant_id = $1
           AND g.is_active = true
           AND m.is_available = true
           AND g.id = ANY($2::uuid[])
           AND m.id = ANY($3::uuid[])
         FOR SHARE OF m, g`,
        [
          restaurantId,
          groups.map((group) => group.id),
          requestedModifierIds,
        ]
      )).rows
  if (modifierRows.length !== requestedModifierIds.length) {
    throw new DiningError('A selected add-on is unavailable for this menu item', 409)
  }

  const modifierSnapshots = input.modifierSelections.flatMap((selection) => {
    const group = groups.find((candidate) => candidate.id === selection.groupId)
    return selection.modifierIds.map((id) => {
      const row = modifierRows.find((candidate) => candidate.id === id && candidate.modifier_group_id === selection.groupId)
      if (!group || !row) throw new DiningError('A selected add-on is not assigned to this menu item', 400)
      return {
        id: row.id,
        groupId: group.id,
        groupNameTa: row.group_name_ta,
        groupNameEn: row.group_name_en,
        nameTa: row.modifier_name_ta,
        nameEn: row.modifier_name_en,
        additionalPrice: Number(row.additional_price),
      }
    })
  })

  const price = calculateOrderPriceSnapshot(
    Number(item.base_price),
    variant,
    modifierSnapshots.map((modifier) => ({
      id: String(modifier.id),
      nameTa: String(modifier.nameTa),
      nameEn: String(modifier.nameEn),
      additionalPrice: Number(modifier.additionalPrice),
    })),
    input.quantity,
    Number(item.tax_percent)
  )
  return {
    menuItemId: item.id,
    quantity: input.quantity,
    note: input.note ?? '',
    itemName: item.name,
    itemNameTa: item.name_ta,
    kitchenStation: item.kitchen_station,
    variantSnapshot: variant ?? {},
    modifierSnapshots,
    price,
  }
}

export class PostgresDiningStore implements DiningStore {
  constructor(
    private readonly pool: Pool,
    private readonly notificationHub: WaiterNotificationHub
  ) {}

  async listTables(restaurantId: string): Promise<unknown[]> {
    const result = await this.pool.query(
      `SELECT t.id, t.table_number, t.label, t.seats, t.is_active, t.created_at, t.updated_at,
              COUNT(s.id) FILTER (WHERE s.status = 'open')::integer AS active_guest_session_count
       FROM restaurant_tables t
       LEFT JOIN guest_sessions s
         ON s.restaurant_id = t.restaurant_id AND s.table_id = t.id
       WHERE t.restaurant_id = $1
       GROUP BY t.id
       ORDER BY t.table_number`,
      [restaurantId]
    )
    return result.rows
  }

  async createTable(restaurantId: string, input: TableInput): Promise<unknown> {
    try {
      const result = await this.pool.query(
        `INSERT INTO restaurant_tables (restaurant_id, table_number, label, seats, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, table_number, label, seats, is_active, created_at, updated_at`,
        [restaurantId, input.tableNumber, input.label, input.seats, input.isActive]
      )
      return result.rows[0]
    } catch (error) {
      return mapTableConflict(error)
    }
  }

  async updateTable(restaurantId: string, tableId: string, input: TableUpdate): Promise<unknown | null> {
    if (Object.keys(input).length === 0) throw new DiningError('At least one field is required', 400)
    try {
      return await inTransaction(this.pool, async (client) => {
        const existing = await client.query<{ id: string }>(
          'SELECT id FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2 FOR UPDATE',
          [tableId, restaurantId]
        )
        if (!existing.rows[0]) return null
        if (input.tableNumber !== undefined || input.isActive === false) {
          const sessions = await client.query(
            `SELECT id FROM guest_sessions
             WHERE restaurant_id = $1 AND table_id = $2 AND status = 'open'
             LIMIT 1`,
            [restaurantId, tableId]
          )
          if (sessions.rows[0]) {
            throw new DiningError('A table with an open guest session cannot be renumbered or deactivated', 409)
          }
        }
        const result = await client.query(
          `UPDATE restaurant_tables SET
             table_number = COALESCE($3, table_number),
             label = COALESCE($4, label),
             seats = COALESCE($5, seats),
             is_active = COALESCE($6, is_active),
             updated_at = now()
           WHERE id = $1 AND restaurant_id = $2
           RETURNING id, table_number, label, seats, is_active, created_at, updated_at`,
          [tableId, restaurantId, input.tableNumber ?? null, input.label ?? null,
           input.seats ?? null, input.isActive ?? null]
        )
        return result.rows[0] ?? null
      })
    } catch (error) {
      return mapTableConflict(error)
    }
  }

  async listGuestSessions(restaurantId: string, tableId: string, actor: AuthenticatedStaff): Promise<unknown[]> {
    const result = await this.pool.query(
      `SELECT s.id, s.table_id, s.guest_label, s.status, s.opened_by_staff_id,
              s.opened_at, s.closed_at, b.id AS bill_id, b.bill_number, b.status AS bill_status,
              b.subtotal, b.tax_total, b.total
       FROM guest_sessions s
       JOIN restaurant_tables t ON t.id = s.table_id AND t.restaurant_id = s.restaurant_id
       JOIN guest_bills b ON b.guest_session_id = s.id AND b.restaurant_id = s.restaurant_id
       WHERE s.restaurant_id = $1 AND s.table_id = $2
         AND ($3::boolean OR s.opened_by_staff_id = $4)
       ORDER BY s.opened_at DESC`,
      [restaurantId, tableId, actor.role === 'owner' || actor.role === 'cashier', actor.staffId]
    )
    return result.rows
  }

  async createGuestSession(
    restaurantId: string,
    tableId: string,
    actor: AuthenticatedStaff,
    guestLabel: string
  ): Promise<unknown> {
    return inTransaction(this.pool, async (client) => {
      const table = await client.query(
        `SELECT id FROM restaurant_tables
         WHERE id = $1 AND restaurant_id = $2 AND is_active = true
         FOR UPDATE`,
        [tableId, restaurantId]
      )
      if (!table.rows[0]) throw new DiningError('Active table was not found in this hotel', 404)
      const session = await client.query<{ id: string; opened_at: Date }>(
        `INSERT INTO guest_sessions (restaurant_id, table_id, opened_by_staff_id, guest_label)
         VALUES ($1, $2, $3, $4)
         RETURNING id, opened_at`,
        [restaurantId, tableId, actor.staffId, guestLabel]
      )
      const bill = await client.query<{ id: string; bill_number: string }>(
        `INSERT INTO guest_bills (restaurant_id, guest_session_id)
         VALUES ($1, $2)
         RETURNING id, bill_number`,
        [restaurantId, session.rows[0].id]
      )
      return {
        id: session.rows[0].id,
        tableId,
        guestLabel,
        status: 'open',
        openedByStaffId: actor.staffId,
        openedAt: session.rows[0].opened_at,
        bill: {
          id: bill.rows[0].id,
          billNumber: bill.rows[0].bill_number,
          status: 'open',
          subtotal: 0,
          taxTotal: 0,
          total: 0,
        },
      }
    })
  }

  async listGuestSessionOrders(
    restaurantId: string,
    guestSessionId: string,
    actor: AuthenticatedStaff
  ): Promise<unknown[]> {
    const result = await this.pool.query(
      `SELECT o.id, o.order_number, o.status, o.subtotal, o.tax_total, o.total,
              o.created_at, o.updated_at,
              json_agg(json_build_object(
                'id', i.id,
                'menuItemId', i.menu_item_id,
                'name', i.item_name_snapshot,
                'nameTa', i.item_name_ta_snapshot,
                'note', i.item_note_snapshot,
                'variant', i.variant_snapshot,
                'modifiers', i.modifiers_snapshot,
                'quantity', i.quantity,
                'baseUnitPrice', i.base_unit_price,
                'modifiersUnitPrice', i.modifiers_unit_price,
                'unitPrice', i.final_unit_price,
                'totalPrice', i.final_total_price,
                'taxPercent', i.tax_percent_snapshot,
                'taxTotal', i.tax_total_price
              ) ORDER BY i.created_at, i.id) AS items
       FROM dining_orders o
       JOIN guest_sessions s
         ON s.restaurant_id = o.restaurant_id AND s.id = o.guest_session_id
       JOIN order_item_snapshots i
         ON i.restaurant_id = o.restaurant_id AND i.order_id = o.id
       WHERE o.restaurant_id = $1 AND o.guest_session_id = $2
         AND ($3::boolean OR o.waiter_staff_id = $4)
       GROUP BY o.id
       ORDER BY o.created_at, o.order_number`,
      [restaurantId, guestSessionId, actor.role === 'owner' || actor.role === 'cashier', actor.staffId]
    )
    return result.rows
  }

  async submitOrder(restaurantId: string, actor: AuthenticatedStaff, input: SubmitOrderInput): Promise<OrderResult> {
    const requestHash = hashOrderRequest(input.items, input.guestSessionId)
    let createdNewOrder = false
    const result = await inTransaction(this.pool, async (client) => {
      const existing = await client.query<{ id: string; request_hash: string; waiter_staff_id: string }>(
        `SELECT id, request_hash, waiter_staff_id FROM dining_orders
         WHERE restaurant_id = $1 AND idempotency_key = $2`,
        [restaurantId, input.idempotencyKey]
      )
      if (existing.rows[0]) {
        if (actor.role === 'waiter' && existing.rows[0].waiter_staff_id !== actor.staffId) {
          throw new DiningError('This order belongs to another waiter', 403)
        }
        if (existing.rows[0].request_hash.trim() !== requestHash) {
          throw new DiningError('Idempotency key was already used with a different order', 409)
        }
        return loadOrderResult(client, restaurantId, existing.rows[0].id, true)
      }

      const sessionResult = await client.query<{
        table_id: string
        opened_by_staff_id: string
        session_status: string
        bill_id: string
        bill_status: string
      }>(
        `SELECT s.table_id, s.opened_by_staff_id, s.status AS session_status,
                b.id AS bill_id, b.status AS bill_status
         FROM guest_sessions s
         JOIN guest_bills b
           ON b.restaurant_id = s.restaurant_id AND b.guest_session_id = s.id
         WHERE s.restaurant_id = $1 AND s.id = $2
         FOR UPDATE OF s, b`,
        [restaurantId, input.guestSessionId]
      )
      const session = sessionResult.rows[0]
      if (!session) throw new DiningError('Guest session was not found in this hotel', 404)
      if (session.session_status !== 'open' || session.bill_status !== 'open') {
        throw new DiningError('Orders can only be added to an open guest session and bill', 409)
      }
      if (actor.role === 'waiter' && session.opened_by_staff_id !== actor.staffId) {
        throw new DiningError('This guest session belongs to another waiter', 403)
      }

      const priceLines: PriceLine[] = []
      for (const item of input.items) {
        priceLines.push(await buildPriceLine(client, restaurantId, item))
      }
      const subtotal = priceLines.reduce((sum, line) => sum + line.price.finalTotalPrice, 0)
      const taxTotal = priceLines.reduce((sum, line) => sum + line.price.taxTotalPrice, 0)
      const roundedSubtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100
      const roundedTaxTotal = Math.round((taxTotal + Number.EPSILON) * 100) / 100
      const total = Math.round((roundedSubtotal + roundedTaxTotal + Number.EPSILON) * 100) / 100

      const inserted = await client.query<{ id: string; order_number: string }>(
        `INSERT INTO dining_orders
         (restaurant_id, table_id, guest_session_id, guest_bill_id, waiter_staff_id,
          created_by_staff_id, idempotency_key, request_hash, subtotal, tax_total, total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (restaurant_id, idempotency_key) DO NOTHING
         RETURNING id, order_number`,
        [restaurantId, session.table_id, input.guestSessionId, session.bill_id,
         session.opened_by_staff_id, actor.staffId, input.idempotencyKey, requestHash,
         roundedSubtotal, roundedTaxTotal, total]
      )
      if (!inserted.rows[0]) {
        const concurrent = await client.query<{ id: string; request_hash: string; waiter_staff_id: string }>(
          `SELECT id, request_hash, waiter_staff_id FROM dining_orders
           WHERE restaurant_id = $1 AND idempotency_key = $2`,
          [restaurantId, input.idempotencyKey]
        )
        if (concurrent.rows[0] && actor.role === 'waiter' && concurrent.rows[0].waiter_staff_id !== actor.staffId) {
          throw new DiningError('This order belongs to another waiter', 403)
        }
        if (!concurrent.rows[0] || concurrent.rows[0].request_hash.trim() !== requestHash) {
          throw new DiningError('Idempotency key was already used with a different order', 409)
        }
        return loadOrderResult(client, restaurantId, concurrent.rows[0].id, true)
      }
      const orderId = inserted.rows[0].id

      const itemIds: string[] = []
      for (const line of priceLines) {
        const snapshot = await client.query<{ id: string }>(
          `INSERT INTO order_item_snapshots
           (restaurant_id, order_id, menu_item_id, item_name_snapshot, item_name_ta_snapshot, variant_snapshot,
            item_note_snapshot, modifiers_snapshot, combo_snapshot, quantity, base_unit_price, modifiers_unit_price,
            final_unit_price, final_total_price, kitchen_station_snapshot,
            tax_percent_snapshot, tax_total_price)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'[]'::jsonb,$9,$10,$11,$12,$13,$14,$15,$16)
           RETURNING id`,
          [restaurantId, orderId, line.menuItemId, line.itemName, line.itemNameTa, line.variantSnapshot,
           line.note ?? '',
           JSON.stringify(line.modifierSnapshots), line.quantity, line.price.baseUnitPrice,
           line.price.modifiersUnitPrice, line.price.finalUnitPrice, line.price.finalTotalPrice,
           line.kitchenStation, line.price.taxPercent, line.price.taxTotalPrice]
        )
        itemIds.push(snapshot.rows[0].id)
      }

      await client.query(
        `INSERT INTO dining_order_status_history
         (restaurant_id, order_id, previous_status, new_status, changed_by_staff_id)
         VALUES ($1,$2,NULL,'submitted',$3)`,
        [restaurantId, orderId, actor.staffId]
      )
      const ticket = await client.query<{ id: string }>(
        `INSERT INTO kitchen_kot_tickets (restaurant_id, order_id, created_by_staff_id)
         VALUES ($1,$2,$3)
         RETURNING id`,
        [restaurantId, orderId, actor.staffId]
      )
      for (const [index, itemId] of itemIds.entries()) {
        await client.query(
          `INSERT INTO kitchen_kot_items
           (restaurant_id, kot_ticket_id, order_id, order_item_snapshot_id, quantity, kitchen_station_snapshot)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [restaurantId, ticket.rows[0].id, orderId, itemId,
           priceLines[index].quantity, priceLines[index].kitchenStation]
        )
      }
      await client.query(
        `INSERT INTO kitchen_kot_status_history
         (restaurant_id, kot_ticket_id, order_id, previous_status, new_status, changed_by_staff_id)
         VALUES ($1,$2,$3,NULL,'queued',$4)`,
        [restaurantId, ticket.rows[0].id, orderId, actor.staffId]
      )
      await client.query(
        `UPDATE guest_bills SET
           subtotal = subtotal + $3,
           tax_total = tax_total + $4,
           total = total + $5,
           updated_at = now()
         WHERE restaurant_id = $1 AND id = $2`,
        [restaurantId, session.bill_id, roundedSubtotal, roundedTaxTotal, total]
      )
      createdNewOrder = true
      return loadOrderResult(client, restaurantId, orderId, false)
    })
    if (createdNewOrder) this.notificationHub.publishKitchenUpdate(restaurantId)
    return result
  }

  async listKitchenTickets(restaurantId: string, status?: KitchenTicketStatus): Promise<unknown[]> {
    const values: unknown[] = [restaurantId]
    const statusClause = status ? 'AND k.status = $2' : "AND k.status <> 'cancelled'"
    if (status) values.push(status)
    const result = await this.pool.query(
      `SELECT k.id, k.kot_number, k.status, k.created_at, o.id AS order_id,
              o.order_number, o.guest_session_id, s.guest_label,
              w.name AS waiter_name, t.table_number,
              json_agg(json_build_object(
                'id', ki.id, 'name', i.item_name_snapshot, 'nameTa', i.item_name_ta_snapshot,
                'quantity', ki.quantity, 'status', ki.status,
                'note', i.item_note_snapshot,
                'variant', i.variant_snapshot, 'modifiers', i.modifiers_snapshot,
                'kitchenStation', ki.kitchen_station_snapshot,
                'history', COALESCE((
                  SELECT json_agg(json_build_object(
                    'previousStatus', ih.previous_status,
                    'newStatus', ih.new_status,
                    'note', ih.note,
                    'createdAt', ih.created_at
                  ) ORDER BY ih.created_at, ih.id)
                  FROM kitchen_kot_item_status_history ih
                  WHERE ih.restaurant_id = ki.restaurant_id AND ih.kot_item_id = ki.id
                ), '[]'::json)
              ) ORDER BY i.created_at, i.id) AS items
              ,(SELECT COALESCE(json_agg(json_build_object(
                'previousStatus', h.previous_status,
                'newStatus', h.new_status,
                'note', h.note,
                'createdAt', h.created_at
              ) ORDER BY h.created_at, h.id), '[]'::json)
               FROM kitchen_kot_status_history h
               WHERE h.restaurant_id = k.restaurant_id AND h.kot_ticket_id = k.id) AS status_history
       FROM kitchen_kot_tickets k
       JOIN dining_orders o ON o.restaurant_id = k.restaurant_id AND o.id = k.order_id
       JOIN restaurant_tables t ON t.restaurant_id = o.restaurant_id AND t.id = o.table_id
       JOIN guest_sessions s ON s.restaurant_id = o.restaurant_id AND s.id = o.guest_session_id
       JOIN staff w ON w.hotel_id = o.restaurant_id AND w.id = o.waiter_staff_id
       JOIN kitchen_kot_items ki ON ki.restaurant_id = k.restaurant_id AND ki.kot_ticket_id = k.id
       JOIN order_item_snapshots i
         ON i.restaurant_id = ki.restaurant_id AND i.id = ki.order_item_snapshot_id
       WHERE k.restaurant_id = $1 ${statusClause}
       GROUP BY k.id, o.id, t.id, s.id, w.id
       ORDER BY k.created_at, k.kot_number
       LIMIT 100`,
      values
    )
    return result.rows
  }

  async updateKotStatus(
    restaurantId: string,
    ticketId: string,
    actor: AuthenticatedStaff,
    status: KotStatus,
    note: string
  ): Promise<unknown | null> {
    const result = await inTransaction(this.pool, async (client) => {
      const result = await client.query<{
        id: string
        order_id: string
        status: string
        order_status: string
      }>(
        `SELECT k.id, k.order_id, k.status, o.status AS order_status
         FROM kitchen_kot_tickets k
         JOIN dining_orders o ON o.restaurant_id = k.restaurant_id AND o.id = k.order_id
         WHERE k.restaurant_id = $1 AND k.id = $2
         FOR UPDATE OF k, o`,
        [restaurantId, ticketId]
      )
      const ticket = result.rows[0]
      if (!ticket) return null
      if (!canTransitionKot(ticket.status, status)) {
        throw new DiningError(`KOT cannot transition from ${ticket.status} to ${status}`, 409)
      }
      const updated = await client.query(
        `UPDATE kitchen_kot_tickets SET status = $3, updated_at = now()
         WHERE restaurant_id = $1 AND id = $2
         RETURNING id, kot_number, order_id, status, created_at, updated_at`,
        [restaurantId, ticketId, status]
      )
      await client.query(
        `INSERT INTO kitchen_kot_status_history
         (restaurant_id, kot_ticket_id, order_id, previous_status, new_status, changed_by_staff_id, note)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [restaurantId, ticketId, ticket.order_id, ticket.status, status, actor.staffId, note]
      )
      const items = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM kitchen_kot_items
         WHERE restaurant_id = $1 AND kot_ticket_id = $2
         FOR UPDATE`,
        [restaurantId, ticketId]
      )
      for (const item of items.rows) {
        if (item.status === status) continue
        await client.query(
          `UPDATE kitchen_kot_items SET status = $3
           WHERE restaurant_id = $1 AND id = $2`,
          [restaurantId, item.id, status]
        )
        await client.query(
          `INSERT INTO kitchen_kot_item_status_history
           (restaurant_id, kot_item_id, previous_status, new_status, changed_by_staff_id, note)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [restaurantId, item.id, item.status, status, actor.staffId, note]
        )
      }

      const nextOrderStatus = status === 'preparing' ? 'preparing' : status === 'ready' ? 'ready' : null
      if (nextOrderStatus && ticket.order_status !== nextOrderStatus) {
        await client.query(
          `UPDATE dining_orders SET status = $3, updated_at = now()
           WHERE restaurant_id = $1 AND id = $2`,
          [restaurantId, ticket.order_id, nextOrderStatus]
        )
        await client.query(
          `INSERT INTO dining_order_status_history
           (restaurant_id, order_id, previous_status, new_status, changed_by_staff_id)
           VALUES ($1,$2,$3,$4,$5)`,
          [restaurantId, ticket.order_id, ticket.order_status, nextOrderStatus, actor.staffId]
        )
      }
      const notification = status === 'ready'
        ? await insertReadyNotification(client, restaurantId, ticketId, ticket.order_id)
        : null
      return { ticket: updated.rows[0], notification }
    })
    if (result?.notification) this.notificationHub.publish(result.notification)
    if (result) this.notificationHub.publishKitchenUpdate(restaurantId)
    return result?.ticket ?? null
  }

  async updateKotItemReady(
    restaurantId: string,
    itemId: string,
    actor: AuthenticatedStaff,
    note: string
  ): Promise<unknown | null> {
    const result = await inTransaction(this.pool, async (client) => {
      const selected = await client.query<{
        id: string
        kot_ticket_id: string
        order_id: string
        ticket_status: string
        order_status: string
      }>(
        `SELECT ki.id, ki.kot_ticket_id, ki.order_id,
                k.status AS ticket_status, o.status AS order_status
         FROM kitchen_kot_items ki
         JOIN kitchen_kot_tickets k
           ON k.restaurant_id = ki.restaurant_id AND k.id = ki.kot_ticket_id
         JOIN dining_orders o
           ON o.restaurant_id = ki.restaurant_id AND o.id = ki.order_id
         WHERE ki.restaurant_id = $1 AND ki.id = $2
         FOR UPDATE OF k, o`,
        [restaurantId, itemId]
      )
      const item = selected.rows[0]
      if (!item) return null
      const itemResult = await client.query<{ status: string }>(
        `SELECT status FROM kitchen_kot_items
         WHERE restaurant_id = $1 AND id = $2
         FOR UPDATE`,
        [restaurantId, itemId]
      )
      if (!canMarkKotItemReady(item.ticket_status, itemResult.rows[0]?.status ?? '')) {
        throw new DiningError('Only a preparing KOT item can be marked ready', 409)
      }

      await client.query(
        `UPDATE kitchen_kot_items SET status = 'ready'
         WHERE restaurant_id = $1 AND id = $2`,
        [restaurantId, itemId]
      )
      await client.query(
        `INSERT INTO kitchen_kot_item_status_history
         (restaurant_id, kot_item_id, previous_status, new_status, changed_by_staff_id, note)
         VALUES ($1,$2,'preparing','ready',$3,$4)`,
        [restaurantId, itemId, actor.staffId, note]
      )

      const remaining = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count
         FROM kitchen_kot_items
         WHERE restaurant_id = $1 AND kot_ticket_id = $2 AND status <> 'ready'`,
        [restaurantId, item.kot_ticket_id]
      )
      let notification: WaiterReadyNotification | null = null
      if (Number(remaining.rows[0]?.count ?? 0) === 0) {
        await client.query(
          `UPDATE kitchen_kot_tickets SET status = 'ready', updated_at = now()
           WHERE restaurant_id = $1 AND id = $2`,
          [restaurantId, item.kot_ticket_id]
        )
        await client.query(
          `INSERT INTO kitchen_kot_status_history
           (restaurant_id, kot_ticket_id, order_id, previous_status, new_status, changed_by_staff_id, note)
           VALUES ($1,$2,$3,'preparing','ready',$4,$5)`,
          [restaurantId, item.kot_ticket_id, item.order_id, actor.staffId, 'All items are ready']
        )
        if (item.order_status !== 'ready') {
          await client.query(
            `UPDATE dining_orders SET status = 'ready', updated_at = now()
             WHERE restaurant_id = $1 AND id = $2`,
            [restaurantId, item.order_id]
          )
          await client.query(
            `INSERT INTO dining_order_status_history
             (restaurant_id, order_id, previous_status, new_status, changed_by_staff_id)
             VALUES ($1,$2,$3,'ready',$4)`,
            [restaurantId, item.order_id, item.order_status, actor.staffId]
          )
        }
        notification = await insertReadyNotification(
          client,
          restaurantId,
          item.kot_ticket_id,
          item.order_id
        )
      }
      return {
        item: { id: item.id, status: 'ready', ticketStatus: Number(remaining.rows[0]?.count ?? 0) === 0 ? 'ready' : 'preparing' },
        notification,
      }
    })
    if (result?.notification) this.notificationHub.publish(result.notification)
    if (result) this.notificationHub.publishKitchenUpdate(restaurantId)
    return result?.item ?? null
  }

  async serveOrder(restaurantId: string, orderId: string, actor: AuthenticatedStaff): Promise<unknown | null> {
    return inTransaction(this.pool, async (client) => {
      const result = await client.query<{
        status: string
        waiter_staff_id: string
      }>(
        `SELECT status, waiter_staff_id
         FROM dining_orders
         WHERE restaurant_id = $1 AND id = $2
         FOR UPDATE`,
        [restaurantId, orderId]
      )
      const order = result.rows[0]
      if (!order) return null
      if (actor.role === 'waiter' && order.waiter_staff_id !== actor.staffId) {
        throw new DiningError('This order belongs to another waiter', 403)
      }
      if (order.status !== 'ready') {
        throw new DiningError('Only a ready order can be marked served', 409)
      }
      const updated = await client.query(
        `UPDATE dining_orders SET status = 'served', updated_at = now()
         WHERE restaurant_id = $1 AND id = $2
         RETURNING id, order_number, status, updated_at`,
        [restaurantId, orderId]
      )
      await client.query(
        `INSERT INTO dining_order_status_history
         (restaurant_id, order_id, previous_status, new_status, changed_by_staff_id)
         VALUES ($1,$2,$3,'served',$4)`,
        [restaurantId, orderId, order.status, actor.staffId]
      )
      return updated.rows[0]
    })
  }

  async listWaiterReadyNotifications(restaurantId: string, staffId: string): Promise<unknown[]> {
    const result = await this.pool.query(
      `SELECT n.id, n.order_id AS "orderId", o.order_number::text AS "orderNumber",
              o.guest_session_id AS "guestSessionId", o.table_id AS "tableId",
              t.table_number AS "tableNumber", n.created_at AS "createdAt",
              n.read_at AS "readAt"
       FROM waiter_ready_notifications n
       JOIN dining_orders o
         ON o.restaurant_id = n.restaurant_id AND o.id = n.order_id
       JOIN restaurant_tables t
         ON t.restaurant_id = o.restaurant_id AND t.id = o.table_id
       WHERE n.restaurant_id = $1 AND n.waiter_staff_id = $2
       ORDER BY n.created_at DESC
       LIMIT 100`,
      [restaurantId, staffId]
    )
    return result.rows
  }

  async markWaiterNotificationRead(
    restaurantId: string,
    staffId: string,
    notificationId: string
  ): Promise<unknown | null> {
    const result = await this.pool.query(
      `WITH updated AS (
         UPDATE waiter_ready_notifications
         SET read_at = COALESCE(read_at, now())
         WHERE restaurant_id = $1 AND waiter_staff_id = $2 AND id = $3
         RETURNING id, restaurant_id, order_id, created_at, read_at
       )
       SELECT updated.id, updated.order_id AS "orderId",
              o.order_number::text AS "orderNumber",
              o.guest_session_id AS "guestSessionId", o.table_id AS "tableId",
              t.table_number AS "tableNumber", updated.created_at AS "createdAt",
              updated.read_at AS "readAt"
       FROM updated
       JOIN dining_orders o
         ON o.restaurant_id = updated.restaurant_id AND o.id = updated.order_id
       JOIN restaurant_tables t
         ON t.restaurant_id = o.restaurant_id AND t.id = o.table_id`,
      [restaurantId, staffId, notificationId]
    )
    return result.rows[0] ?? null
  }
}
