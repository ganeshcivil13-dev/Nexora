import { useCallback } from 'react'
import type { MenuCategory, MenuItem, MenuItemFormInput, ServiceResult } from '../services/contracts'
import { services } from '../services'

export function useMenu(restaurantId: string | undefined) {
  const fetchMenu = useCallback(async (): Promise<{ items: MenuItem[]; categories: MenuCategory[]; error: string | null }> => {
    if (!restaurantId) return { items: [], categories: [], error: null }
    const [itemsResult, categoriesResult] = await Promise.all([
      services.menuItems.list(restaurantId),
      services.menuCategories.list(restaurantId),
    ])
    if (itemsResult.error !== null) return { items: [], categories: [], error: itemsResult.error }
    if (categoriesResult.error !== null) return { items: [], categories: [], error: categoriesResult.error }
    return { items: itemsResult.data, categories: categoriesResult.data, error: null }
  }, [restaurantId])

  const ensureCategory = useCallback(
    async (name: string): Promise<ServiceResult<string>> => {
      if (!restaurantId) return { data: null, error: 'Not signed in to a restaurant' }
      return services.menuCategories.ensure(restaurantId, name)
    },
    [restaurantId]
  )

  const createCategory = useCallback(
    async (name: string) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.menuCategories.create(restaurantId, name)
      return { error: result.error }
    },
    [restaurantId]
  )

  const updateCategory = useCallback(
    async (id: string, name: string, position: number) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.menuCategories.update(id, restaurantId, name, position)
      return { error: result.error }
    },
    [restaurantId]
  )

  const deleteCategory = useCallback(
    async (id: string) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.menuCategories.delete(id, restaurantId)
      return { error: result.error }
    },
    [restaurantId]
  )

  const reorderCategories = useCallback(
    async (orderedIds: string[]) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.menuCategories.reorder(restaurantId, orderedIds)
      return { error: result.error }
    },
    [restaurantId]
  )

  const addMenuItem = useCallback(
    async (input: MenuItemFormInput) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const cat = await ensureCategory(input.category)
      if (cat.error !== null) return { error: cat.error }
      const result = await services.menuItems.create(restaurantId, cat.data, input)
      return { error: result.error }
    },
    [restaurantId, ensureCategory]
  )

  const updateMenuItem = useCallback(
    async (
      id: string,
      input: MenuItemFormInput
    ) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const cat = await ensureCategory(input.category)
      if (cat.error !== null) return { error: cat.error }
      const result = await services.menuItems.update(id, restaurantId, cat.data, input)
      return { error: result.error }
    },
    [restaurantId, ensureCategory]
  )

  const toggleMenuItem = useCallback(
    async (id: string, available: boolean) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.menuItems.setAvailable(id, restaurantId, available)
      return { error: result.error }
    },
    [restaurantId]
  )

  const deleteMenuItem = useCallback(
    async (id: string) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.menuItems.delete(id, restaurantId)
      return { error: result.error }
    },
    [restaurantId]
  )

  const duplicateMenuItem = useCallback(
    async (id: string, categoryId: string) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.menuItems.duplicate(id, restaurantId, categoryId)
      return { error: result.error }
    },
    [restaurantId]
  )

  const setAvailabilityMany = useCallback(
    async (ids: string[], available: boolean) => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.menuItems.setAvailabilityMany(ids, restaurantId, available)
      return { error: result.error }
    },
    [restaurantId]
  )

  return {
    fetchMenu,
    createCategory,
    updateCategory,
    deleteCategory,
    reorderCategories,
    addMenuItem,
    updateMenuItem,
    toggleMenuItem,
    deleteMenuItem,
    duplicateMenuItem,
    setAvailabilityMany,
  }
}
