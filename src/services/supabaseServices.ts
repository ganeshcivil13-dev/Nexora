import { supabase } from '../lib/supabase'
import type {
  AppServices,
  AuthUser,
  ImageBucket,
  ServiceResult,
} from './contracts'

function toResult<T>(data: T, error: { message: string } | null): ServiceResult<T> {
  return error ? { data: null, error: error.message } : { data, error: null }
}

function toAuthUser(user: { id: string; email?: string } | null): AuthUser | null {
  return user ? { id: user.id, email: user.email ?? '' } : null
}

export function createSupabaseServices(): AppServices {
  return {
    auth: {
      getSession: async () => {
        const { data, error } = await supabase.auth.getSession()
        return toResult(toAuthUser(data.session?.user ?? null), error)
      },
      onAuthStateChange: (listener) => {
        const { data } = supabase.auth.onAuthStateChange((_event, session) => {
          listener(toAuthUser(session?.user ?? null))
        })
        return () => data.subscription.unsubscribe()
      },
      signIn: async (email, password) => {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        return toResult(null, error)
      },
      signUp: async ({ email, password }) => {
        const { data, error } = await supabase.auth.signUp({ email, password })
        if (error) return { data: null, error: error.message }
        const user = toAuthUser(data.user)
        return user
          ? { data: user, error: null }
          : { data: null, error: 'Registration failed. Please try again.' }
      },
      signOut: async () => {
        const { error } = await supabase.auth.signOut()
        return toResult(null, error)
      },
    },
    restaurants: {
      getForOwner: async (ownerId) => {
        const { data, error } = await supabase
          .from('restaurants')
          .select('*')
          .eq('owner_id', ownerId)
          .maybeSingle()
        return toResult(data, error)
      },
      create: async (details) => {
        if ('restaurantName' in details) {
          const { error } = await supabase.from('restaurants').insert({
            name: details.restaurantName,
            owner_name: details.ownerName,
            email: details.email,
            mobile: details.mobile,
            address: details.address,
          })
          return toResult(null, error)
        }
        const { error } = await supabase.from('restaurants').insert(details)
        return toResult(null, error)
      },
      updateSettings: async (id, settings) => {
        const { error } = await supabase.from('restaurants').update(settings).eq('id', id)
        return toResult(null, error)
      },
    },
    menuCategories: {
      list: async (restaurantId) => {
        const { data, error } = await supabase
          .from('menu_categories')
          .select('*')
          .eq('restaurant_id', restaurantId)
          .eq('is_active', true)
          .order('position', { ascending: true })
        return toResult(data ?? [], error)
      },
      ensure: async (restaurantId, name) => {
        const existing = await supabase
          .from('menu_categories')
          .select('id')
          .eq('restaurant_id', restaurantId)
          .eq('name', name)
          .maybeSingle()
        if (existing.error) return { data: null, error: existing.error.message }
        if (existing.data) return { data: existing.data.id, error: null }

        const created = await supabase
          .from('menu_categories')
          .insert({ restaurant_id: restaurantId, name })
          .select('id')
          .single()
        if (created.error) return { data: null, error: created.error.message }
        if (!created.data) return { data: null, error: 'Could not create menu category.' }
        return { data: created.data.id, error: null }
      },
      create: async (restaurantId, name) => {
        const trimmed = name.trim()
        if (!trimmed) return { data: null, error: 'Category name is required.' }
        const { data, error } = await supabase
          .from('menu_categories')
          .insert({ restaurant_id: restaurantId, name: trimmed })
          .select('id')
          .single()
        if (error) return { data: null, error: error.message }
        return { data: data.id, error: null }
      },
      update: async (id, restaurantId, name, position) => {
        const trimmed = name.trim()
        if (!trimmed) return { data: null, error: 'Category name is required.' }
        const { error } = await supabase
          .from('menu_categories')
          .update({ name: trimmed, position })
          .eq('id', id)
          .eq('restaurant_id', restaurantId)
        return toResult(null, error)
      },
      delete: async (id, restaurantId) => {
        await supabase
          .from('menu_items')
          .update({ category_id: null })
          .eq('category_id', id)
          .eq('restaurant_id', restaurantId)
        const { error } = await supabase
          .from('menu_categories')
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .eq('id', id)
          .eq('restaurant_id', restaurantId)
        return toResult(null, error)
      },
      reorder: async (restaurantId, orderedIds) => {
        const updates = orderedIds.map((id, position) =>
          supabase
            .from('menu_categories')
            .update({ position })
            .eq('id', id)
            .eq('restaurant_id', restaurantId)
        )
        const results = await Promise.all(updates)
        const error = results.find((result) => result.error)?.error
        return toResult(null, error ?? null)
      },
    },
    menuItems: {
      list: async (restaurantId) => {
        const { data, error } = await supabase
          .from('menu_items')
          .select('*')
          .eq('restaurant_id', restaurantId)
          .order('created_at', { ascending: true })
        return toResult(data ?? [], error)
      },
      create: async (restaurantId, categoryId, input) => {
        const { error } = await supabase.from('menu_items').insert({
          restaurant_id: restaurantId,
          category_id: categoryId,
          name: input.name,
          name_ta: input.localNameTamil ?? input.localName ?? '',
          description: input.description,
          price: input.price,
          ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
          image_url: input.imageUrl,
          food_type: input.foodType,
          preparation_time: input.preparationTime,
          kitchen_station: input.kitchenStation ?? '',
          tax_percent: input.taxPercent ?? 0,
          allergens: input.allergens ?? [],
          dine_in: input.dineIn ?? true,
          takeaway: input.takeaway ?? true,
          featured: input.featured ?? false,
          todays_special: input.todaysSpecial ?? false,
          chef_special: input.chefSpecial ?? false,
          recommended: input.recommended ?? false,
          seasonal: input.seasonal ?? false,
          offer_label: input.offerLabel ?? '',
          display_order: input.displayOrder ?? 0,
          portions: input.portions ?? [],
          modifiers: input.modifiers ?? [],
          available: true,
        })
        return toResult(null, error)
      },
      update: async (id, restaurantId, categoryId, input) => {
        const { error } = await supabase
          .from('menu_items')
          .update({
            category_id: categoryId,
            name: input.name,
            name_ta: input.localNameTamil ?? input.localName ?? '',
            description: input.description,
            price: input.price,
            ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
            image_url: input.imageUrl,
            food_type: input.foodType,
            preparation_time: input.preparationTime ?? null,
            kitchen_station: input.kitchenStation ?? '',
            tax_percent: input.taxPercent ?? 0,
            allergens: input.allergens ?? [],
            dine_in: input.dineIn ?? true,
            takeaway: input.takeaway ?? true,
            featured: input.featured ?? false,
            todays_special: input.todaysSpecial ?? false,
            chef_special: input.chefSpecial ?? false,
            recommended: input.recommended ?? false,
            seasonal: input.seasonal ?? false,
            offer_label: input.offerLabel ?? '',
            display_order: input.displayOrder ?? 0,
            portions: input.portions ?? [],
            modifiers: input.modifiers ?? [],
            updated_at: new Date().toISOString(),
          })
          .eq('id', id)
          .eq('restaurant_id', restaurantId)
        return toResult(null, error)
      },
      setAvailable: async (id, restaurantId, available) => {
        const { error } = await supabase
          .from('menu_items')
          .update({ available })
          .eq('id', id)
          .eq('restaurant_id', restaurantId)
        return toResult(null, error)
      },
      delete: async (id, restaurantId) => {
        const history = await supabase
          .from('order_items')
          .select('id', { count: 'exact', head: true })
          .eq('menu_item_id', id)
        if (history.error) return { data: null, error: history.error.message }
        if ((history.count ?? 0) > 0) {
          const deactivated = await supabase
            .from('menu_items')
            .update({ available: false, updated_at: new Date().toISOString() })
            .eq('id', id)
            .eq('restaurant_id', restaurantId)
          return toResult(null, deactivated.error)
        }
        const { error } = await supabase
          .from('menu_items')
          .delete()
          .eq('id', id)
          .eq('restaurant_id', restaurantId)
        return toResult(null, error)
      },
      duplicate: async (id, restaurantId, categoryId) => {
        const source = await supabase
          .from('menu_items')
          .select('*')
          .eq('id', id)
          .eq('restaurant_id', restaurantId)
          .single()
        if (source.error) return { data: null, error: source.error.message }
        if (!source.data) return { data: null, error: 'Food item was not found.' }
        const copy = source.data
        const { error } = await supabase.from('menu_items').insert({
          restaurant_id: restaurantId,
          category_id: categoryId,
          name: `${copy.name} (Copy)`,
          name_ta: copy.name_ta ? `${copy.name_ta} (Copy)` : '',
          description: copy.description ?? '',
          price: copy.price,
          quantity: copy.quantity,
          image_url: copy.image_url ?? '',
          food_type: copy.food_type,
          preparation_time: copy.preparation_time,
          kitchen_station: copy.kitchen_station ?? '',
          tax_percent: copy.tax_percent ?? 0,
          allergens: copy.allergens ?? [],
          dine_in: copy.dine_in ?? true,
          takeaway: copy.takeaway ?? true,
          featured: copy.featured ?? false,
          todays_special: copy.todays_special ?? false,
          chef_special: copy.chef_special ?? false,
          recommended: copy.recommended ?? false,
          seasonal: copy.seasonal ?? false,
          offer_label: copy.offer_label ?? '',
          display_order: copy.display_order ?? 0,
          portions: copy.portions ?? [],
          modifiers: copy.modifiers ?? [],
          available: false,
        })
        return toResult(null, error)
      },
      setAvailabilityMany: async (ids, restaurantId, available) => {
        if (ids.length === 0) return { data: null, error: null }
        const { error } = await supabase
          .from('menu_items')
          .update({ available })
          .in('id', ids)
          .eq('restaurant_id', restaurantId)
        return toResult(null, error)
      },
    },
    orders: {
      list: async (restaurantId) => {
        const { data, error } = await supabase
          .from('orders')
          .select('*')
          .eq('restaurant_id', restaurantId)
          .order('created_at', { ascending: false })
        return toResult(data ?? [], error)
      },
      create: async (restaurantId, input) => {
        const lastOrder = await supabase
          .from('orders')
          .select('order_number')
          .eq('restaurant_id', restaurantId)
          .order('order_number', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (lastOrder.error) return { data: null, error: lastOrder.error.message }

        const { error } = await supabase.from('orders').insert({
          restaurant_id: restaurantId,
          order_number: (lastOrder.data?.order_number ?? 0) + 1,
          customer_name: input.customerName || 'Walk-in Customer',
          items_text: input.itemsText,
          total_amount: input.totalAmount,
          status: input.status ?? 'Pending',
          table_number: input.tableNumber ?? null,
        })
        return toResult(null, error)
      },
      updateStatus: async (id, restaurantId, status) => {
        const { error } = await supabase
          .from('orders')
          .update({ status })
          .eq('id', id)
          .eq('restaurant_id', restaurantId)
        return toResult(null, error)
      },
      delete: async (id, restaurantId) => {
        const { error } = await supabase
          .from('orders')
          .delete()
          .eq('id', id)
          .eq('restaurant_id', restaurantId)
        return toResult(null, error)
      },
    },
    images: {
      upload: async (restaurantId: string, file: File, bucket: ImageBucket) => {
        const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg'
        const path = `${restaurantId}/${bucket === 'restaurant-logos' ? 'logo-' : ''}${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
        const { error } = await supabase.storage
          .from(bucket)
          .upload(path, file, { contentType: file.type, upsert: false })
        if (error) return { data: null, error: error.message }

        const { data } = supabase.storage.from(bucket).getPublicUrl(path)
        return { data: data.publicUrl, error: null }
      },
    },
  }
}
