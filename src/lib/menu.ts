import { useCallback } from 'react'
import { supabase, type MenuCategory, type MenuItem } from './supabase'

export function useMenu(restaurantId: string | undefined) {
  const fetchMenu = useCallback(async (): Promise<{ items: MenuItem[]; categories: MenuCategory[]; error: string | null }> => {
    if (!restaurantId) return { items: [], categories: [], error: null }
    const [itemsRes, catsRes] = await Promise.all([
      supabase.from('menu_items').select('*').eq('restaurant_id', restaurantId).order('created_at', { ascending: true }),
      supabase.from('menu_categories').select('*').eq('restaurant_id', restaurantId).order('position', { ascending: true }),
    ])
    if (itemsRes.error) return { items: [], categories: [], error: itemsRes.error.message }
    if (catsRes.error) return { items: [], categories: [], error: catsRes.error.message }
    return { items: itemsRes.data ?? [], categories: catsRes.data ?? [], error: null }
  }, [restaurantId])

  const ensureCategory = useCallback(
    async (name: string): Promise<{ id: string | null; error: string | null }> => {
      if (!restaurantId) return { id: null, error: 'Not signed in to a restaurant' }
      const existing = await supabase
        .from('menu_categories')
        .select('id')
        .eq('restaurant_id', restaurantId)
        .eq('name', name)
        .maybeSingle()
      if (existing.error) return { id: null, error: existing.error.message }
      if (existing.data) return { id: existing.data.id, error: null }

      const { data, error } = await supabase
        .from('menu_categories')
        .insert({ restaurant_id: restaurantId, name })
        .select('id')
        .single()
      if (error) return { id: null, error: error.message }
      return { id: data.id, error: null }
    },
    [restaurantId]
  )

  const addMenuItem = useCallback(
    async (input: {
      name: string
      category: string
      description: string
      price: number
      quantity?: number
      imageUrl: string
      foodType: 'veg' | 'non-veg'
    }) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const cat = await ensureCategory(input.category)
      if (cat.error) return { error: cat.error }
      const { error } = await supabase.from('menu_items').insert({
        restaurant_id: restaurantId,
        category_id: cat.id,
        name: input.name,
        description: input.description,
        price: input.price,
        ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
        image_url: input.imageUrl,
        food_type: input.foodType,
        available: true,
      })
      return { error: error?.message ?? null }
    },
    [restaurantId, ensureCategory]
  )

  const updateMenuItem = useCallback(
    async (
      id: string,
      input: {
        name: string
        category: string
        description: string
        price: number
        quantity?: number
        imageUrl: string
        foodType: 'veg' | 'non-veg'
      }
    ) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const cat = await ensureCategory(input.category)
      if (cat.error) return { error: cat.error }
      const { error } = await supabase
        .from('menu_items')
        .update({
          category_id: cat.id,
          name: input.name,
          description: input.description,
          price: input.price,
          ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
          image_url: input.imageUrl,
          food_type: input.foodType,
        })
        .eq('id', id)
        .eq('restaurant_id', restaurantId)
      return { error: error?.message ?? null }
    },
    [restaurantId, ensureCategory]
  )

  const toggleMenuItem = useCallback(
    async (id: string, available: boolean) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const { error } = await supabase
        .from('menu_items')
        .update({ available })
        .eq('id', id)
        .eq('restaurant_id', restaurantId)
      return { error: error?.message ?? null }
    },
    [restaurantId]
  )

  const deleteMenuItem = useCallback(
    async (id: string) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const { error } = await supabase
        .from('menu_items')
        .delete()
        .eq('id', id)
        .eq('restaurant_id', restaurantId)
      return { error: error?.message ?? null }
    },
    [restaurantId]
  )

  return { fetchMenu, addMenuItem, updateMenuItem, toggleMenuItem, deleteMenuItem }
}
