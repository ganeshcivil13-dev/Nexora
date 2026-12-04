import { useCallback } from 'react'
import type { NewOrderInput, Order } from '../services/contracts'
import { services } from '../services'

export function useOrders(restaurantId: string | undefined) {
  const fetchOrders = useCallback(async (): Promise<{ orders: Order[]; error: string | null }> => {
    if (!restaurantId) return { orders: [], error: null }
    const result = await services.orders.list(restaurantId)
    if (result.error !== null) return { orders: [], error: result.error }
    return { orders: result.data, error: null }
  }, [restaurantId])

  const addOrder = useCallback(
    async (input: NewOrderInput): Promise<{ error: string | null }> => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.orders.create(restaurantId, input)
      return { error: result.error }
    },
    [restaurantId]
  )

  const updateOrderStatus = useCallback(
    async (id: string, status: Order['status']): Promise<{ error: string | null }> => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.orders.updateStatus(id, restaurantId, status)
      return { error: result.error }
    },
    [restaurantId]
  )

  const deleteOrder = useCallback(
    async (id: string): Promise<{ error: string | null }> => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const result = await services.orders.delete(id, restaurantId)
      return { error: result.error }
    },
    [restaurantId]
  )

  return { fetchOrders, addOrder, updateOrderStatus, deleteOrder }
}
