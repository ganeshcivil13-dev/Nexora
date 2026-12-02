import { useCallback } from 'react'
import { supabase, type Order } from './supabase'

export function useOrders(restaurantId: string | undefined) {
  const fetchOrders = useCallback(async (): Promise<{ orders: Order[]; error: string | null }> => {
    if (!restaurantId) return { orders: [], error: null }
    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .order('created_at', { ascending: false })
    if (error) return { orders: [], error: error.message }
    return { orders: data ?? [], error: null }
  }, [restaurantId])

  const addOrder = useCallback(
    async (input: {
      customerName: string
      itemsText: string
      totalAmount: number
      status?: Order['status']
      tableNumber?: number | null
    }): Promise<{ error: string | null }> => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const { data: lastOrder } = await supabase
        .from('orders')
        .select('order_number')
        .eq('restaurant_id', restaurantId)
        .order('order_number', { ascending: false })
        .limit(1)
        .maybeSingle()

      const { error } = await supabase.from('orders').insert({
        restaurant_id: restaurantId,
        order_number: (lastOrder?.order_number ?? 0) + 1,
        customer_name: input.customerName || 'Walk-in Customer',
        items_text: input.itemsText,
        total_amount: input.totalAmount,
        status: input.status ?? 'Pending',
        table_number: input.tableNumber ?? null,
      })
      return { error: error?.message ?? null }
    },
    [restaurantId]
  )

  const updateOrderStatus = useCallback(
    async (id: string, status: Order['status']): Promise<{ error: string | null }> => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const { error } = await supabase
        .from('orders')
        .update({ status })
        .eq('id', id)
        .eq('restaurant_id', restaurantId)
      return { error: error?.message ?? null }
    },
    [restaurantId]
  )

  const deleteOrder = useCallback(
    async (id: string): Promise<{ error: string | null }> => {
      if (!restaurantId) return { error: 'Not signed in to a restaurant' }
      const { error } = await supabase
        .from('orders')
        .delete()
        .eq('id', id)
        .eq('restaurant_id', restaurantId)
      return { error: error?.message ?? null }
    },
    [restaurantId]
  )

  return { fetchOrders, addOrder, updateOrderStatus, deleteOrder }
}
