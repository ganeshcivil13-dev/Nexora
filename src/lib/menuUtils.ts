import type { MenuItem, MenuModifier, PortionOption } from '../services/contracts'

export function getPortionPrice(
  food: Pick<MenuItem, 'price' | 'portions'>,
  portionName: PortionOption['name'] = 'Regular'
): number {
  const base = Number(food.price)
  const selected = food.portions?.find((portion) => portion.name === portionName)
  if (selected) return Number(selected.price)
  if (portionName === 'Small') return Math.round(base * 0.85 * 100) / 100
  if (portionName === 'Large') return Math.round(base * 1.35 * 100) / 100
  return base
}

export function calculateItemPrice(
  food: Pick<MenuItem, 'price' | 'portions'>,
  portionName: PortionOption['name'],
  modifiers: MenuModifier[],
  quantity: number
): number {
  const safeQuantity = Math.max(1, Math.floor(quantity || 1))
  const modifierTotal = modifiers.reduce((sum, modifier) => sum + Number(modifier.price), 0)
  return Math.round((getPortionPrice(food, portionName) + modifierTotal) * safeQuantity * 100) / 100
}

export function canOrderItem(food: MenuItem): boolean {
  return food.available && (food.dine_in !== false) && (food.takeaway !== false)
}
