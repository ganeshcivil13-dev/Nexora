import type {
  ComboCreateInput,
  ComboOffer,
  LocalMenuApiService,
  MenuItemVariant,
  MenuModifierOption,
  ModifierGroup,
  ModifierGroupInput,
  ModifierInput,
  OrderItemSnapshotInput,
  ServiceResult,
} from './contracts'

const localApiUrl = (import.meta.env.VITE_LOCAL_API_URL as string | undefined)?.replace(/\/$/, '') ?? 'http://localhost:3001'

async function request<T>(path: string, init?: RequestInit): Promise<ServiceResult<T>> {
  try {
    const response = await fetch(`${localApiUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...init?.headers,
      },
    })
    if (response.status === 204) return { data: null as T, error: null }
    const body = await response.json().catch(() => ({ error: 'Invalid server response' }))
    if (!response.ok) return { data: null, error: typeof body.error === 'string' ? body.error : 'Request failed' }
    return { data: body as T, error: null }
  } catch {
    return { data: null, error: 'Local API is unavailable' }
  }
}

export function createLocalMenuApiService(): LocalMenuApiService {
  const unwrapped = async <T>(path: string, key: string, init?: RequestInit): Promise<ServiceResult<T>> => {
    const result = await request<Record<string, T>>(path, init)
    if (result.error !== null) return result
    return { data: result.data[key], error: null }
  }

  return {
    listLocalCategories: async (restaurantId) => {
      const result = await request<{ categories: Array<Record<string, unknown>> }>(`/api/restaurants/${restaurantId}/menu/categories`)
      if (result.error !== null) return { data: null, error: result.error }
      return {
        data: result.data.categories as Array<{ id: string; restaurant_id: string; name_en: string; name_ta: string; position: number; is_active: boolean }>,
        error: null,
      }
    },
    createLocalCategory: (restaurantId, input) =>
      unwrapped<Record<string, unknown>>(`/api/restaurants/${restaurantId}/menu/categories`, 'category', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    updateLocalCategory: (restaurantId, categoryId, input) =>
      unwrapped<Record<string, unknown>>(`/api/restaurants/${restaurantId}/menu/categories/${categoryId}`, 'category', {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    deactivateLocalCategory: (restaurantId, categoryId) =>
      request<null>(`/api/restaurants/${restaurantId}/menu/categories/${categoryId}`, { method: 'DELETE' }),
    listLocalItems: async (restaurantId, filters = {}) => {
      const params = new URLSearchParams()
      if (filters.search) params.set('search', filters.search)
      if (filters.categoryId) params.set('categoryId', filters.categoryId)
      if (filters.foodType) params.set('foodType', filters.foodType)
      if (filters.sort) params.set('sort', filters.sort)
      const suffix = params.size > 0 ? `?${params.toString()}` : ''
      const result = await request<{ items: Array<Record<string, unknown>> }>(`/api/restaurants/${restaurantId}/menu/items${suffix}`)
      if (result.error !== null) return { data: null, error: result.error }
      return { data: result.data.items, error: null }
    },
    createLocalItem: (restaurantId, input) =>
      unwrapped<Record<string, unknown>>(`/api/restaurants/${restaurantId}/menu/items`, 'item', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    updateLocalItem: (restaurantId, itemId, input) =>
      unwrapped<Record<string, unknown>>(`/api/restaurants/${restaurantId}/menu/items/${itemId}`, 'item', {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    deactivateLocalItem: (restaurantId, itemId) =>
      unwrapped<Record<string, unknown>>(`/api/restaurants/${restaurantId}/menu/items/${itemId}/deactivate`, 'item', {
        method: 'POST',
      }),
    listVariants: async (restaurantId, menuItemId) => {
      const result = await request<{ variants: MenuItemVariant[] }>(`/api/restaurants/${restaurantId}/menu-items/${menuItemId}/variants`)
      return result.error !== null
        ? result
        : { data: result.data.variants, error: null }
    },
    createVariant: (restaurantId, input) =>
      unwrapped<MenuItemVariant>(`/api/restaurants/${restaurantId}/menu-item-variants`, 'variant', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    updateVariant: (restaurantId, variantId, input) =>
      unwrapped<MenuItemVariant>(`/api/restaurants/${restaurantId}/menu-item-variants/${variantId}`, 'variant', {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    deactivateVariant: (restaurantId, variantId) =>
      unwrapped<MenuItemVariant>(`/api/restaurants/${restaurantId}/menu-item-variants/${variantId}/deactivate`, 'variant', {
        method: 'POST',
      }),
    listModifierGroups: async (restaurantId) => {
      const result = await request<{ groups: ModifierGroup[] }>(`/api/restaurants/${restaurantId}/modifier-groups`)
      return result.error !== null
        ? result
        : { data: result.data.groups, error: null }
    },
    createModifierGroup: (restaurantId, input: ModifierGroupInput) =>
      unwrapped<ModifierGroup>(`/api/restaurants/${restaurantId}/modifier-groups`, 'group', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    updateModifierGroup: (restaurantId, groupId, input) =>
      unwrapped<ModifierGroup>(`/api/restaurants/${restaurantId}/modifier-groups/${groupId}`, 'group', {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    createModifier: (restaurantId, groupId, input: ModifierInput) =>
      unwrapped<MenuModifierOption>(`/api/restaurants/${restaurantId}/modifier-groups/${groupId}/modifiers`, 'modifier', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    updateModifier: (restaurantId, modifierId, input) =>
      unwrapped<MenuModifierOption>(`/api/restaurants/${restaurantId}/modifiers/${modifierId}`, 'modifier', {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    removeModifier: (restaurantId, modifierId) =>
      request<null>(`/api/restaurants/${restaurantId}/modifiers/${modifierId}`, { method: 'DELETE' }),
    assignModifierGroup: (restaurantId, menuItemId, groupId) =>
      request<null>(`/api/restaurants/${restaurantId}/menu-items/${menuItemId}/modifier-groups/${groupId}`, { method: 'POST' }),
    removeModifierAssignment: (restaurantId, menuItemId, groupId) =>
      request<null>(`/api/restaurants/${restaurantId}/menu-items/${menuItemId}/modifier-groups/${groupId}`, { method: 'DELETE' }),
    listCombos: async (restaurantId) => {
      const result = await request<{ combos: ComboOffer[] }>(`/api/restaurants/${restaurantId}/combos`)
      return result.error !== null
        ? result
        : { data: result.data.combos, error: null }
    },
    createCombo: (restaurantId, input: ComboCreateInput) =>
      unwrapped<ComboOffer>(`/api/restaurants/${restaurantId}/combos`, 'combo', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    updateCombo: (restaurantId, comboId, input) =>
      unwrapped<ComboOffer>(`/api/restaurants/${restaurantId}/combos/${comboId}`, 'combo', {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    addComboItem: (restaurantId, comboId, input) =>
      request<null>(`/api/restaurants/${restaurantId}/combos/${comboId}/items`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    removeComboItem: (restaurantId, comboId, menuItemId) =>
      request<null>(`/api/restaurants/${restaurantId}/combos/${comboId}/items/${menuItemId}`, { method: 'DELETE' }),
    calculateCombo: (restaurantId, comboId) =>
      request<{
        comboPrice: number
        regularTotal: number
        storedRegularTotal: number
        available: boolean
        unavailableItems: string[]
      }>(`/api/restaurants/${restaurantId}/combos/${comboId}/calculate`),
    createOrderItemSnapshot: (restaurantId, input: OrderItemSnapshotInput) =>
      request<unknown>(`/api/restaurants/${restaurantId}/orders/${input.orderId}/item-snapshot`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
  }
}

export const localMenuApi = createLocalMenuApiService()
