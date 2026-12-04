import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool } from '../db/pool.js'
import { calculateComboTotal, calculateFinalMenuItemPrice, validateModifierSelections } from '../menu/pricing.js'

const uuid = z.string().uuid()
const positiveMoney = z.number().finite().nonnegative()
const moneyInput = z.preprocess(
  (value) => typeof value === 'string' ? Number(value) : value,
  z.number().finite().nonnegative()
)

const variantCreateSchema = z.object({
  menuItemId: uuid,
  variantNameTa: z.string().trim().min(1).max(120),
  variantNameEn: z.string().trim().min(1).max(120),
  price: positiveMoney,
  displayOrder: z.number().int().nonnegative().default(0),
  isAvailable: z.boolean().default(true),
})

const variantUpdateSchema = z.object({
  variantNameTa: z.string().trim().min(1).max(120).optional(),
  variantNameEn: z.string().trim().min(1).max(120).optional(),
  price: positiveMoney.optional(),
  displayOrder: z.number().int().nonnegative().optional(),
  isAvailable: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required')

const modifierGroupSchema = z.object({
  groupNameTa: z.string().trim().min(1).max(120),
  groupNameEn: z.string().trim().min(1).max(120),
  selectionType: z.enum(['single', 'multiple']),
  minimumSelections: z.number().int().nonnegative(),
  maximumSelections: z.number().int().min(1),
  isRequired: z.boolean().default(false),
  displayOrder: z.number().int().nonnegative().default(0),
  isActive: z.boolean().default(true),
}).superRefine((value, ctx) => {
  if (value.selectionType === 'single' && value.maximumSelections !== 1) {
    ctx.addIssue({ code: 'custom', message: 'Single-selection groups require maximumSelections to equal 1', path: ['maximumSelections'] })
  }
  if (value.minimumSelections > value.maximumSelections) {
    ctx.addIssue({ code: 'custom', message: 'minimumSelections cannot exceed maximumSelections', path: ['minimumSelections'] })
  }
})

const modifierUpdateSchema = z.object({
  groupNameTa: z.string().trim().min(1).max(120).optional(),
  groupNameEn: z.string().trim().min(1).max(120).optional(),
  selectionType: z.enum(['single', 'multiple']).optional(),
  minimumSelections: z.number().int().nonnegative().optional(),
  maximumSelections: z.number().int().min(1).optional(),
  isRequired: z.boolean().optional(),
  displayOrder: z.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
}).superRefine((value, ctx) => {
  if (value.selectionType === 'single' && value.maximumSelections !== undefined && value.maximumSelections !== 1) {
    ctx.addIssue({ code: 'custom', message: 'Single-selection groups require maximumSelections to equal 1', path: ['maximumSelections'] })
  }
  if (value.minimumSelections !== undefined && value.maximumSelections !== undefined && value.minimumSelections > value.maximumSelections) {
    ctx.addIssue({ code: 'custom', message: 'minimumSelections cannot exceed maximumSelections', path: ['minimumSelections'] })
  }
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required')
const modifierSchema = z.object({
  modifierNameTa: z.string().trim().min(1).max(120),
  modifierNameEn: z.string().trim().min(1).max(120),
  additionalPrice: positiveMoney,
  isAvailable: z.boolean().default(true),
  displayOrder: z.number().int().nonnegative().default(0),
})

const modifierUpdateItemSchema = z.object({
  modifierNameTa: z.string().trim().min(1).max(120).optional(),
  modifierNameEn: z.string().trim().min(1).max(120).optional(),
  additionalPrice: positiveMoney.optional(),
  isAvailable: z.boolean().optional(),
  displayOrder: z.number().int().nonnegative().optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required')

const comboSchema = z.object({
  comboNameTa: z.string().trim().min(1).max(160),
  comboNameEn: z.string().trim().min(1).max(160),
  descriptionTa: z.string().trim().max(1000).default(''),
  descriptionEn: z.string().trim().max(1000).default(''),
  comboImage: z.string().trim().max(2000).default(''),
  comboPrice: moneyInput,
  validFrom: z.string().datetime().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
  isAvailable: z.boolean().default(true),
  displayOrder: z.number().int().nonnegative().default(0),
  items: z.array(z.object({
    menuItemId: uuid,
    quantity: z.number().int().min(1).max(99).default(1),
    isOptional: z.boolean().default(false),
  })).min(1).max(100),
}).superRefine((value, ctx) => {
  if (value.validFrom && value.validUntil && value.validUntil < value.validFrom) {
    ctx.addIssue({ code: 'custom', message: 'validUntil cannot be before validFrom', path: ['validUntil'] })
  }
  const unique = new Set(value.items.map((item) => item.menuItemId))
  if (unique.size !== value.items.length) {
    ctx.addIssue({ code: 'custom', message: 'Duplicate combo items are not allowed', path: ['items'] })
  }
})

const comboUpdateSchema = z.object({
  comboNameTa: z.string().trim().min(1).max(160).optional(),
  comboNameEn: z.string().trim().min(1).max(160).optional(),
  descriptionTa: z.string().trim().max(1000).optional(),
  descriptionEn: z.string().trim().max(1000).optional(),
  comboImage: z.string().trim().max(2000).optional(),
  comboPrice: moneyInput.optional(),
  validFrom: z.string().datetime().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
  isAvailable: z.boolean().optional(),
  displayOrder: z.number().int().nonnegative().optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required')

function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  return schema.parse(value)
}

export function registerMenuRoutes(app: FastifyInstance): void {
  app.get('/api/restaurants/:restaurantId/menu/categories', async (request, reply) => {
    const params = z.object({ restaurantId: uuid }).parse(request.params)
    const result = await pool.query(
      `SELECT * FROM menu_categories
       WHERE restaurant_id = $1
       ORDER BY position, name_en`,
      [params.restaurantId]
    )
    return reply.send({ categories: result.rows })
  })

  app.post('/api/restaurants/:restaurantId/menu/categories', async (request, reply) => {
    const params = z.object({ restaurantId: uuid }).parse(request.params)
    const body = z.object({
      nameEn: z.string().trim().min(1).max(160),
      nameTa: z.string().trim().max(160).default(''),
      position: z.number().int().nonnegative().default(0),
      isActive: z.boolean().default(true),
    }).parse(request.body)
    const result = await pool.query(
      `INSERT INTO menu_categories
       (restaurant_id, name_en, name_ta, position, is_active)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [params.restaurantId, body.nameEn, body.nameTa, body.position, body.isActive]
    )
    return reply.code(201).send({ category: result.rows[0] })
  })

  app.patch('/api/restaurants/:restaurantId/menu/categories/:categoryId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, categoryId: uuid }).parse(request.params)
    const body = z.object({
      nameEn: z.string().trim().min(1).max(160).optional(),
      nameTa: z.string().trim().max(160).optional(),
      position: z.number().int().nonnegative().optional(),
      isActive: z.boolean().optional(),
    }).refine((value) => Object.keys(value).length > 0, 'At least one field is required').parse(request.body)
    const result = await pool.query(
      `UPDATE menu_categories SET
         name_en = COALESCE($3, name_en),
         name_ta = COALESCE($4, name_ta),
         position = COALESCE($5, position),
         is_active = COALESCE($6, is_active),
         updated_at = now()
       WHERE id = $1 AND restaurant_id = $2
       RETURNING *`,
      [params.categoryId, params.restaurantId, body.nameEn ?? null, body.nameTa ?? null,
       body.position ?? null, body.isActive ?? null]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Category was not found in this hotel' })
    return reply.send({ category: result.rows[0] })
  })

  app.delete('/api/restaurants/:restaurantId/menu/categories/:categoryId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, categoryId: uuid }).parse(request.params)
    const result = await pool.query(
      `UPDATE menu_categories SET is_active = false, updated_at = now()
       WHERE id = $1 AND restaurant_id = $2
       RETURNING id`,
      [params.categoryId, params.restaurantId]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Category was not found in this hotel' })
    return reply.code(204).send()
  })

  app.get('/api/restaurants/:restaurantId/menu/items', async (request, reply) => {
    const params = z.object({ restaurantId: uuid }).parse(request.params)
    const query = z.object({
      search: z.string().trim().max(160).optional(),
      categoryId: uuid.optional(),
      foodType: z.enum(['veg', 'non-veg', 'egg']).optional(),
      sort: z.enum(['name', 'price-low', 'price-high', 'newest']).default('name'),
    }).parse(request.query)
    const values: unknown[] = [params.restaurantId]
    const clauses = ['restaurant_id = $1']
    if (query.search) {
      values.push(`%${query.search}%`)
      clauses.push(`(name ILIKE $${values.length} OR name_ta ILIKE $${values.length} OR description ILIKE $${values.length})`)
    }
    if (query.categoryId) {
      values.push(query.categoryId)
      clauses.push(`category_id = $${values.length}`)
    }
    if (query.foodType) {
      values.push(query.foodType)
      clauses.push(`food_type = $${values.length}`)
    }
    const orderBy = query.sort === 'price-low'
      ? 'base_price ASC, name ASC'
      : query.sort === 'price-high'
        ? 'base_price DESC, name ASC'
        : query.sort === 'newest'
          ? 'created_at DESC'
          : 'name ASC'
    const result = await pool.query(
      `SELECT * FROM menu_items WHERE ${clauses.join(' AND ')} ORDER BY ${orderBy}`,
      values
    )
    return reply.send({ items: result.rows })
  })

  const menuItemSchema = z.object({
    categoryId: uuid.nullable().optional(),
    nameEn: z.string().trim().min(1).max(160),
    nameTa: z.string().trim().max(160).default(''),
    description: z.string().trim().max(2000).default(''),
    basePrice: moneyInput,
    foodType: z.enum(['veg', 'non-veg', 'egg']).default('veg'),
    imageUrl: z.string().trim().max(2000).default(''),
    quantity: z.number().finite().nonnegative().nullable().optional(),
    preparationTime: z.number().int().nonnegative().nullable().optional(),
    kitchenStation: z.string().trim().max(160).default(''),
    taxPercent: z.number().finite().min(0).max(100).default(0),
    allergens: z.array(z.string().trim().max(80)).max(50).default([]),
    dineIn: z.boolean().default(true),
    takeaway: z.boolean().default(true),
    featured: z.boolean().default(false),
    todaysSpecial: z.boolean().default(false),
    chefSpecial: z.boolean().default(false),
    recommended: z.boolean().default(false),
    seasonal: z.boolean().default(false),
    offerLabel: z.string().trim().max(160).default(''),
    displayOrder: z.number().int().nonnegative().default(0),
    isAvailable: z.boolean().default(true),
    portions: z.array(z.object({
      name: z.string().trim().min(1).max(80),
      price: positiveMoney,
      isAvailable: z.boolean().default(true),
    })).max(20).default([]),
  })

  app.post('/api/restaurants/:restaurantId/menu/items', async (request, reply) => {
    const params = z.object({ restaurantId: uuid }).parse(request.params)
    const body = parsed(menuItemSchema, request.body)
    if (body.categoryId) {
      const category = await pool.query(
        'SELECT id FROM menu_categories WHERE id = $1 AND restaurant_id = $2',
        [body.categoryId, params.restaurantId]
      )
      if (category.rowCount === 0) return reply.code(400).send({ error: 'Category was not found in this hotel' })
    }
    const result = await pool.query(
      `INSERT INTO menu_items
       (restaurant_id, category_id, name, name_ta, description, base_price, food_type,
        image_url, quantity, preparation_time, kitchen_station, tax_percent, allergens,
        dine_in, takeaway, featured, todays_special, chef_special, recommended,
        seasonal, offer_label, display_order, portions, is_available)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
       RETURNING *`,
      [params.restaurantId, body.categoryId ?? null, body.nameEn, body.nameTa, body.description,
       body.basePrice, body.foodType, body.imageUrl, body.quantity ?? null, body.preparationTime ?? null,
       body.kitchenStation, body.taxPercent, JSON.stringify(body.allergens), body.dineIn,
       body.takeaway, body.featured, body.todaysSpecial, body.chefSpecial, body.recommended,
       body.seasonal, body.offerLabel, body.displayOrder, JSON.stringify(body.portions), body.isAvailable]
    )
    return reply.code(201).send({ item: result.rows[0] })
  })

  app.patch('/api/restaurants/:restaurantId/menu/items/:itemId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, itemId: uuid }).parse(request.params)
    const body = menuItemSchema.partial().parse(request.body)
    if (Object.keys(body).length === 0) return reply.code(400).send({ error: 'At least one field is required' })
    if (body.categoryId) {
      const category = await pool.query(
        'SELECT id FROM menu_categories WHERE id = $1 AND restaurant_id = $2',
        [body.categoryId, params.restaurantId]
      )
      if (category.rowCount === 0) return reply.code(400).send({ error: 'Category was not found in this hotel' })
    }
    const result = await pool.query(
      `UPDATE menu_items SET
         category_id = COALESCE($3, category_id),
         name = COALESCE($4, name),
         name_ta = COALESCE($5, name_ta),
         description = COALESCE($6, description),
         base_price = COALESCE($7, base_price),
         food_type = COALESCE($8, food_type),
         image_url = COALESCE($9, image_url),
         quantity = COALESCE($10, quantity),
         preparation_time = COALESCE($11, preparation_time),
         kitchen_station = COALESCE($12, kitchen_station),
         tax_percent = COALESCE($13, tax_percent),
         allergens = COALESCE($14, allergens),
         dine_in = COALESCE($15, dine_in),
         takeaway = COALESCE($16, takeaway),
         featured = COALESCE($17, featured),
         todays_special = COALESCE($18, todays_special),
         chef_special = COALESCE($19, chef_special),
         recommended = COALESCE($20, recommended),
         seasonal = COALESCE($21, seasonal),
         offer_label = COALESCE($22, offer_label),
         display_order = COALESCE($23, display_order),
         portions = COALESCE($24, portions),
         is_available = COALESCE($25, is_available),
         updated_at = now()
       WHERE id = $1 AND restaurant_id = $2
       RETURNING *`,
      [params.itemId, params.restaurantId, body.categoryId ?? null, body.nameEn ?? null,
       body.nameTa ?? null, body.description ?? null, body.basePrice ?? null, body.foodType ?? null,
       body.imageUrl ?? null, body.quantity ?? null, body.preparationTime ?? null,
       body.kitchenStation ?? null, body.taxPercent ?? null,
       body.allergens ? JSON.stringify(body.allergens) : null,
       body.dineIn ?? null, body.takeaway ?? null, body.featured ?? null,
       body.todaysSpecial ?? null, body.chefSpecial ?? null, body.recommended ?? null,
       body.seasonal ?? null, body.offerLabel ?? null, body.displayOrder ?? null,
       body.portions ? JSON.stringify(body.portions) : null, body.isAvailable ?? null]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Menu item was not found in this hotel' })
    return reply.send({ item: result.rows[0] })
  })

  app.post('/api/restaurants/:restaurantId/menu/items/:itemId/deactivate', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, itemId: uuid }).parse(request.params)
    const result = await pool.query(
      `UPDATE menu_items SET is_available = false, updated_at = now()
       WHERE id = $1 AND restaurant_id = $2
       RETURNING *`,
      [params.itemId, params.restaurantId]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Menu item was not found in this hotel' })
    return reply.send({ item: result.rows[0] })
  })

  app.get('/api/restaurants/:restaurantId/menu-items/:menuItemId/variants', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, menuItemId: uuid }).parse(request.params)
    const result = await pool.query(
      `SELECT v.*
       FROM menu_item_variants v
       JOIN menu_items m ON m.id = v.menu_item_id
       WHERE m.restaurant_id = $1 AND v.menu_item_id = $2
       ORDER BY v.display_order, v.variant_name_en`,
      [params.restaurantId, params.menuItemId]
    )
    return reply.send({ variants: result.rows })
  })

  app.post('/api/restaurants/:restaurantId/menu-item-variants', async (request, reply) => {
    const params = z.object({ restaurantId: uuid }).parse(request.params)
    const body = parsed(variantCreateSchema, request.body)
    const owner = await pool.query(
      'SELECT id FROM menu_items WHERE id = $1 AND restaurant_id = $2',
      [body.menuItemId, params.restaurantId]
    )
    if (owner.rowCount === 0) return reply.code(404).send({ error: 'Menu item was not found in this hotel' })

    const result = await pool.query(
      `INSERT INTO menu_item_variants
       (menu_item_id, variant_name_ta, variant_name_en, price, display_order, is_available)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [body.menuItemId, body.variantNameTa, body.variantNameEn, body.price, body.displayOrder, body.isAvailable]
    )
    return reply.code(201).send({ variant: result.rows[0] })
  })

  app.patch('/api/restaurants/:restaurantId/menu-item-variants/:variantId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, variantId: uuid }).parse(request.params)
    const body = parsed(variantUpdateSchema, request.body)
    const result = await pool.query(
      `UPDATE menu_item_variants v SET
         variant_name_ta = COALESCE($3, v.variant_name_ta),
         variant_name_en = COALESCE($4, v.variant_name_en),
         price = COALESCE($5, v.price),
         display_order = COALESCE($6, v.display_order),
         is_available = COALESCE($7, v.is_available),
         updated_at = now()
       FROM menu_items m
       WHERE v.menu_item_id = m.id
         AND m.restaurant_id = $1
         AND v.id = $2
       RETURNING v.*`,
      [
        params.restaurantId,
        params.variantId,
        body.variantNameTa ?? null,
        body.variantNameEn ?? null,
        body.price ?? null,
        body.displayOrder ?? null,
        body.isAvailable ?? null,
      ]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Variant was not found in this hotel' })
    return reply.send({ variant: result.rows[0] })
  })

  app.post('/api/restaurants/:restaurantId/menu-item-variants/:variantId/deactivate', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, variantId: uuid }).parse(request.params)
    const result = await pool.query(
      `UPDATE menu_item_variants v SET is_available = false, updated_at = now()
       FROM menu_items m
       WHERE v.menu_item_id = m.id
         AND m.restaurant_id = $1
         AND v.id = $2
       RETURNING v.*`,
      [params.restaurantId, params.variantId]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Variant was not found in this hotel' })
    return reply.send({ variant: result.rows[0] })
  })

  app.get('/api/restaurants/:restaurantId/modifier-groups', async (request, reply) => {
    const params = z.object({ restaurantId: uuid }).parse(request.params)
    const groups = await pool.query(
      `SELECT g.*,
              COALESCE(json_agg(m.* ORDER BY m.display_order, m.modifier_name_en)
                FILTER (WHERE m.id IS NOT NULL), '[]'::json) AS modifiers
       FROM modifier_groups g
       LEFT JOIN menu_item_modifiers m ON m.modifier_group_id = g.id
       WHERE g.restaurant_id = $1
       GROUP BY g.id
       ORDER BY g.display_order, g.group_name_en`,
      [params.restaurantId]
    )
    return reply.send({ groups: groups.rows })
  })

  app.post('/api/restaurants/:restaurantId/modifier-groups', async (request, reply) => {
    const params = z.object({ restaurantId: uuid }).parse(request.params)
    const body = parsed(modifierGroupSchema, request.body)
    validateModifierSelections(body.selectionType, body.minimumSelections, body.maximumSelections, 0)
    const result = await pool.query(
      `INSERT INTO modifier_groups
       (restaurant_id, group_name_ta, group_name_en, selection_type, minimum_selections,
        maximum_selections, is_required, display_order, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [params.restaurantId, body.groupNameTa, body.groupNameEn, body.selectionType,
       body.minimumSelections, body.maximumSelections, body.isRequired, body.displayOrder, body.isActive]
    )
    return reply.code(201).send({ group: result.rows[0] })
  })

  app.patch('/api/restaurants/:restaurantId/modifier-groups/:groupId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, groupId: uuid }).parse(request.params)
    const body = parsed(modifierUpdateSchema, request.body)
    const current = await pool.query(
      'SELECT * FROM modifier_groups WHERE id = $1 AND restaurant_id = $2',
      [params.groupId, params.restaurantId]
    )
    if (current.rowCount === 0) return reply.code(404).send({ error: 'Modifier group was not found in this hotel' })
    const merged = { ...current.rows[0], ...body }
    validateModifierSelections(
      body.selectionType ?? merged.selection_type,
      body.minimumSelections ?? merged.minimum_selections,
      body.maximumSelections ?? merged.maximum_selections,
      0
    )
    const result = await pool.query(
      `UPDATE modifier_groups SET
         group_name_ta = COALESCE($3, group_name_ta),
         group_name_en = COALESCE($4, group_name_en),
         selection_type = COALESCE($5, selection_type),
         minimum_selections = COALESCE($6, minimum_selections),
         maximum_selections = COALESCE($7, maximum_selections),
         is_required = COALESCE($8, is_required),
         display_order = COALESCE($9, display_order),
         is_active = COALESCE($10, is_active),
         updated_at = now()
       WHERE id = $1 AND restaurant_id = $2
       RETURNING *`,
      [params.groupId, params.restaurantId, body.groupNameTa ?? null, body.groupNameEn ?? null,
       body.selectionType ?? null, body.minimumSelections ?? null, body.maximumSelections ?? null,
       body.isRequired ?? null, body.displayOrder ?? null, body.isActive ?? null]
    )
    return reply.send({ group: result.rows[0] })
  })

  app.post('/api/restaurants/:restaurantId/modifier-groups/:groupId/modifiers', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, groupId: uuid }).parse(request.params)
    const body = parsed(modifierSchema, request.body)
    const owner = await pool.query(
      'SELECT id FROM modifier_groups WHERE id = $1 AND restaurant_id = $2',
      [params.groupId, params.restaurantId]
    )
    if (owner.rowCount === 0) return reply.code(404).send({ error: 'Modifier group was not found in this hotel' })
    const result = await pool.query(
      `INSERT INTO menu_item_modifiers
       (modifier_group_id, modifier_name_ta, modifier_name_en, additional_price, is_available, display_order)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [params.groupId, body.modifierNameTa, body.modifierNameEn, body.additionalPrice,
       body.isAvailable, body.displayOrder]
    )
    return reply.code(201).send({ modifier: result.rows[0] })
  })

  app.patch('/api/restaurants/:restaurantId/modifiers/:modifierId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, modifierId: uuid }).parse(request.params)
    const body = parsed(modifierUpdateItemSchema, request.body)
    const result = await pool.query(
      `UPDATE menu_item_modifiers m SET
         modifier_name_ta = COALESCE($3, m.modifier_name_ta),
         modifier_name_en = COALESCE($4, m.modifier_name_en),
         additional_price = COALESCE($5, m.additional_price),
         is_available = COALESCE($6, m.is_available),
         display_order = COALESCE($7, m.display_order),
         updated_at = now()
       FROM modifier_groups g
       WHERE m.modifier_group_id = g.id
         AND g.restaurant_id = $1
         AND m.id = $2
       RETURNING m.*`,
      [params.restaurantId, params.modifierId, body.modifierNameTa ?? null, body.modifierNameEn ?? null,
       body.additionalPrice ?? null, body.isAvailable ?? null, body.displayOrder ?? null]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Modifier was not found in this hotel' })
    return reply.send({ modifier: result.rows[0] })
  })

  app.delete('/api/restaurants/:restaurantId/modifiers/:modifierId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, modifierId: uuid }).parse(request.params)
    const result = await pool.query(
      `DELETE FROM menu_item_modifiers m
       USING modifier_groups g
       WHERE m.modifier_group_id = g.id
         AND g.restaurant_id = $1
         AND m.id = $2
       RETURNING m.id`,
      [params.restaurantId, params.modifierId]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Modifier was not found in this hotel' })
    return reply.code(204).send()
  })

  app.post('/api/restaurants/:restaurantId/menu-items/:menuItemId/modifier-groups/:groupId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, menuItemId: uuid, groupId: uuid }).parse(request.params)
    const ownership = await pool.query(
      `SELECT m.id
       FROM menu_items m
       JOIN modifier_groups g ON g.restaurant_id = m.restaurant_id
       WHERE m.id = $1 AND m.restaurant_id = $2 AND g.id = $3`,
      [params.menuItemId, params.restaurantId, params.groupId]
    )
    if (ownership.rowCount === 0) return reply.code(404).send({ error: 'Menu item or modifier group was not found in this hotel' })
    await pool.query(
      `INSERT INTO menu_item_modifier_assignments (menu_item_id, modifier_group_id)
       VALUES ($1,$2)
       ON CONFLICT DO NOTHING`,
      [params.menuItemId, params.groupId]
    )
    return reply.code(201).send({ assigned: true })
  })

  app.delete('/api/restaurants/:restaurantId/menu-items/:menuItemId/modifier-groups/:groupId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, menuItemId: uuid, groupId: uuid }).parse(request.params)
    const result = await pool.query(
      `DELETE FROM menu_item_modifier_assignments a
       USING menu_items m
       WHERE a.menu_item_id = m.id
         AND m.restaurant_id = $1
         AND a.menu_item_id = $2
         AND a.modifier_group_id = $3
       RETURNING a.menu_item_id`,
      [params.restaurantId, params.menuItemId, params.groupId]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Assignment was not found' })
    return reply.code(204).send()
  })

  app.get('/api/restaurants/:restaurantId/combos', async (request, reply) => {
    const params = z.object({ restaurantId: uuid }).parse(request.params)
    const result = await pool.query(
      `SELECT c.*,
              COALESCE(json_agg(json_build_object(
                'id', ci.id,
                'menuItemId', ci.menu_item_id,
                'quantity', ci.quantity,
                'isOptional', ci.is_optional
              ) ORDER BY ci.created_at) FILTER (WHERE ci.id IS NOT NULL), '[]'::json) AS items
       FROM combo_offers c
       LEFT JOIN combo_offer_items ci ON ci.combo_offer_id = c.id
       WHERE c.restaurant_id = $1
       GROUP BY c.id
       ORDER BY c.display_order, c.combo_name_en`,
      [params.restaurantId]
    )
    return reply.send({ combos: result.rows })
  })

  app.post('/api/restaurants/:restaurantId/combos', async (request, reply) => {
    const params = z.object({ restaurantId: uuid }).parse(request.params)
    const body = parsed(comboSchema, request.body)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const itemIds = body.items.map((item) => item.menuItemId)
      const items = await client.query(
        `SELECT id, name, base_price, is_available
         FROM menu_items
         WHERE restaurant_id = $1 AND id = ANY($2::uuid[])`,
        [params.restaurantId, itemIds]
      )
      if (items.rowCount !== itemIds.length) {
        await client.query('ROLLBACK')
        return reply.code(400).send({ error: 'One or more combo items are not part of this hotel' })
      }
      const unavailable = items.rows.find((item) => item.is_available === false)
      if (unavailable) {
        await client.query('ROLLBACK')
        return reply.code(400).send({ error: 'Unavailable menu items cannot be added to a combo' })
      }
      const prices = body.items.map((item) => ({
        unitPrice: Number(items.rows.find((row) => row.id === item.menuItemId)?.base_price ?? 0),
        quantity: item.quantity,
      }))
      const regularTotal = calculateComboTotal(prices)
      const insert = await client.query(
        `INSERT INTO combo_offers
         (restaurant_id, combo_name_ta, combo_name_en, description_ta, description_en,
          combo_image, regular_total_price, combo_price, valid_from, valid_until,
          is_available, display_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING *`,
        [params.restaurantId, body.comboNameTa, body.comboNameEn, body.descriptionTa, body.descriptionEn,
         body.comboImage, regularTotal, body.comboPrice, body.validFrom ?? null,
         body.validUntil ?? null, body.isAvailable, body.displayOrder]
      )
      const combo = insert.rows[0]
      for (const item of body.items) {
        await client.query(
          `INSERT INTO combo_offer_items (combo_offer_id, menu_item_id, quantity, is_optional)
           VALUES ($1,$2,$3,$4)`,
          [combo.id, item.menuItemId, item.quantity, item.isOptional]
        )
      }
      await client.query('COMMIT')
      return reply.code(201).send({ combo })
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  })

  app.patch('/api/restaurants/:restaurantId/combos/:comboId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, comboId: uuid }).parse(request.params)
    const body = parsed(comboUpdateSchema, request.body)
    if (body.validFrom && body.validUntil && body.validUntil < body.validFrom) {
      return reply.code(400).send({ error: 'validUntil cannot be before validFrom' })
    }
    const result = await pool.query(
      `UPDATE combo_offers SET
         combo_name_ta = COALESCE($3, combo_name_ta),
         combo_name_en = COALESCE($4, combo_name_en),
         description_ta = COALESCE($5, description_ta),
         description_en = COALESCE($6, description_en),
         combo_image = COALESCE($7, combo_image),
         combo_price = COALESCE($8, combo_price),
         valid_from = COALESCE($9, valid_from),
         valid_until = COALESCE($10, valid_until),
         is_available = COALESCE($11, is_available),
         display_order = COALESCE($12, display_order),
         updated_at = now()
       WHERE id = $1 AND restaurant_id = $2
       RETURNING *`,
      [params.comboId, params.restaurantId, body.comboNameTa ?? null, body.comboNameEn ?? null,
       body.descriptionTa ?? null, body.descriptionEn ?? null, body.comboImage ?? null,
       body.comboPrice ?? null, body.validFrom ?? null, body.validUntil ?? null,
       body.isAvailable ?? null, body.displayOrder ?? null]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Combo offer was not found in this hotel' })
    return reply.send({ combo: result.rows[0] })
  })

  app.post('/api/restaurants/:restaurantId/combos/:comboId/items', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, comboId: uuid }).parse(request.params)
    const body = z.object({
      menuItemId: uuid,
      quantity: z.number().int().min(1).max(99).default(1),
      isOptional: z.boolean().default(false),
    }).parse(request.body)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const combo = await client.query(
        'SELECT id FROM combo_offers WHERE id = $1 AND restaurant_id = $2',
        [params.comboId, params.restaurantId]
      )
      if (combo.rowCount === 0) {
        await client.query('ROLLBACK')
        return reply.code(404).send({ error: 'Combo offer was not found in this hotel' })
      }
      const item = await client.query(
        'SELECT id, base_price, is_available FROM menu_items WHERE id = $1 AND restaurant_id = $2',
        [body.menuItemId, params.restaurantId]
      )
      if (item.rowCount === 0) {
        await client.query('ROLLBACK')
        return reply.code(400).send({ error: 'Menu item was not found in this hotel' })
      }
      if (item.rows[0].is_available === false) {
        await client.query('ROLLBACK')
        return reply.code(400).send({ error: 'Unavailable menu items cannot be added to a combo' })
      }
      await client.query(
        `INSERT INTO combo_offer_items (combo_offer_id, menu_item_id, quantity, is_optional)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (combo_offer_id, menu_item_id) DO UPDATE
         SET quantity = EXCLUDED.quantity, is_optional = EXCLUDED.is_optional, updated_at = now()`,
        [params.comboId, body.menuItemId, body.quantity, body.isOptional]
      )
      await client.query(
        `UPDATE combo_offers c SET regular_total_price = (
           SELECT COALESCE(SUM(m.base_price * ci.quantity), 0)
           FROM combo_offer_items ci
           JOIN menu_items m ON m.id = ci.menu_item_id
           WHERE ci.combo_offer_id = c.id
         ), updated_at = now()
         WHERE c.id = $1 AND c.restaurant_id = $2`,
        [params.comboId, params.restaurantId]
      )
      await client.query('COMMIT')
      return reply.code(201).send({ added: true })
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  })

  app.delete('/api/restaurants/:restaurantId/combos/:comboId/items/:menuItemId', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, comboId: uuid, menuItemId: uuid }).parse(request.params)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const ownership = await client.query(
        'SELECT id FROM combo_offers WHERE id = $1 AND restaurant_id = $2',
        [params.comboId, params.restaurantId]
      )
      if (ownership.rowCount === 0) {
        await client.query('ROLLBACK')
        return reply.code(404).send({ error: 'Combo offer was not found in this hotel' })
      }
      const removed = await client.query(
        'DELETE FROM combo_offer_items WHERE combo_offer_id = $1 AND menu_item_id = $2 RETURNING id',
        [params.comboId, params.menuItemId]
      )
      if (removed.rowCount === 0) {
        await client.query('ROLLBACK')
        return reply.code(404).send({ error: 'Combo item was not found' })
      }
      const remaining = await client.query(
        'SELECT COUNT(*)::int AS count FROM combo_offer_items WHERE combo_offer_id = $1',
        [params.comboId]
      )
      if (remaining.rows[0].count === 0) {
        await client.query('ROLLBACK')
        return reply.code(400).send({ error: 'A combo must contain at least one menu item' })
      }
      await client.query(
        `UPDATE combo_offers c SET regular_total_price = (
           SELECT COALESCE(SUM(m.base_price * ci.quantity), 0)
           FROM combo_offer_items ci
           JOIN menu_items m ON m.id = ci.menu_item_id
           WHERE ci.combo_offer_id = c.id
         ), updated_at = now()
         WHERE c.id = $1`,
        [params.comboId]
      )
      await client.query('COMMIT')
      return reply.code(204).send()
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  })

  app.get('/api/restaurants/:restaurantId/combos/:comboId/calculate', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, comboId: uuid }).parse(request.params)
    const result = await pool.query(
      `SELECT c.combo_price, c.regular_total_price, c.is_available,
              ci.quantity, ci.is_optional, m.id AS menu_item_id,
              m.name, m.base_price, m.is_available AS item_available
       FROM combo_offers c
       JOIN combo_offer_items ci ON ci.combo_offer_id = c.id
       JOIN menu_items m ON m.id = ci.menu_item_id
       WHERE c.id = $1 AND c.restaurant_id = $2`,
      [params.comboId, params.restaurantId]
    )
    if (result.rowCount === 0) return reply.code(404).send({ error: 'Combo offer was not found in this hotel' })
    const first = result.rows[0]
    const regularTotal = calculateComboTotal(result.rows.map((row) => ({
      unitPrice: Number(row.base_price),
      quantity: Number(row.quantity),
    })))
    const unavailableItems = result.rows.filter((row) => row.item_available === false).map((row) => row.name)
    return reply.send({
      comboPrice: Number(first.combo_price),
      regularTotal,
      storedRegularTotal: Number(first.regular_total_price),
      available: first.is_available && unavailableItems.length === 0,
      unavailableItems,
    })
  })

  app.post('/api/restaurants/:restaurantId/orders/:orderId/item-snapshot', async (request, reply) => {
    const params = z.object({ restaurantId: uuid, orderId: uuid }).parse(request.params)
    const body = z.object({
      menuItemId: uuid.nullable().optional(),
      comboOfferId: uuid.nullable().optional(),
      itemNameSnapshot: z.string().trim().min(1).max(300),
      variantSnapshot: z.record(z.string(), z.unknown()).default({}),
      modifiersSnapshot: z.array(z.record(z.string(), z.unknown())).default([]),
      comboSnapshot: z.array(z.record(z.string(), z.unknown())).default([]),
      quantity: z.number().int().min(1).max(999),
      baseUnitPrice: positiveMoney,
      modifiersUnitPrice: positiveMoney,
      finalUnitPrice: positiveMoney,
      finalTotalPrice: positiveMoney,
    }).parse(request.body)

    const finalUnitPrice = calculateFinalMenuItemPrice(
      body.baseUnitPrice,
      null,
      (body.modifiersSnapshot as Array<Record<string, unknown>>).map((modifier) => ({
        id: String(modifier['id'] ?? ''),
        nameTa: String(modifier['nameTa'] ?? ''),
        nameEn: String(modifier['nameEn'] ?? ''),
        additionalPrice: Number(modifier['additionalPrice'] ?? 0),
      })),
      body.quantity
    ) / body.quantity
    const roundedFinalUnit = Math.round(finalUnitPrice * 100) / 100
    if (roundedFinalUnit !== body.finalUnitPrice) {
      return reply.code(400).send({ error: 'finalUnitPrice does not match the snapshot calculation' })
    }
    const roundedFinalTotal = Math.round(body.finalUnitPrice * body.quantity * 100) / 100
    if (roundedFinalTotal !== body.finalTotalPrice) {
      return reply.code(400).send({ error: 'finalTotalPrice does not match quantity and final unit price' })
    }

    const result = await pool.query(
      `INSERT INTO order_item_snapshots
       (restaurant_id, order_id, menu_item_id, combo_offer_id, item_name_snapshot,
        variant_snapshot, modifiers_snapshot, combo_snapshot, quantity, base_unit_price,
        modifiers_unit_price, final_unit_price, final_total_price)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [params.restaurantId, params.orderId, body.menuItemId ?? null, body.comboOfferId ?? null,
       body.itemNameSnapshot, body.variantSnapshot, JSON.stringify(body.modifiersSnapshot),
       JSON.stringify(body.comboSnapshot), body.quantity, body.baseUnitPrice,
       body.modifiersUnitPrice, body.finalUnitPrice, body.finalTotalPrice]
    )
    return reply.code(201).send({ snapshot: result.rows[0] })
  })
}
