import type { WaiterReadyNotification } from './types.js'

type Listener = (notification: WaiterReadyNotification) => void
type KitchenListener = () => void

export class WaiterNotificationHub {
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly kitchenListeners = new Map<string, Set<KitchenListener>>()

  subscribe(hotelId: string, staffId: string, listener: Listener): () => void {
    const key = `${hotelId}:${staffId}`
    const listeners = this.listeners.get(key) ?? new Set<Listener>()
    listeners.add(listener)
    this.listeners.set(key, listeners)

    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) this.listeners.delete(key)
    }
  }

  publish(notification: WaiterReadyNotification): void {
    const key = `${notification.hotelId}:${notification.waiterStaffId}`
    for (const listener of this.listeners.get(key) ?? []) {
      listener(notification)
    }
  }

  subscribeKitchen(hotelId: string, listener: KitchenListener): () => void {
    const listeners = this.kitchenListeners.get(hotelId) ?? new Set<KitchenListener>()
    listeners.add(listener)
    this.kitchenListeners.set(hotelId, listeners)

    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) this.kitchenListeners.delete(hotelId)
    }
  }

  publishKitchenUpdate(hotelId: string): void {
    for (const listener of this.kitchenListeners.get(hotelId) ?? []) {
      listener()
    }
  }
}
