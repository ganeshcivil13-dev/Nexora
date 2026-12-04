import { createHash } from 'node:crypto'
import {
  calculateFinalMenuItemPrice,
  calculateMenuItemUnitPrice,
  roundMoney,
  validateModifierSelections,
  type ModifierSelection,
  type VariantSelection,
} from '../menu/pricing.js'
import { DiningError, type OrderLineInput } from './types.js'

export type OrderPriceSnapshot = {
  baseUnitPrice: number
  modifiersUnitPrice: number
  finalUnitPrice: number
  finalTotalPrice: number
  taxPercent: number
  taxTotalPrice: number
}

export function calculateOrderPriceSnapshot(
  basePrice: number,
  variant: VariantSelection,
  modifiers: ModifierSelection[],
  quantity: number,
  taxPercent: number
): OrderPriceSnapshot {
  if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 100) {
    throw new DiningError('Invalid menu tax configuration', 400)
  }

  const baseUnitPrice = variant?.price ?? basePrice
  const modifiersUnitPrice = roundMoney(
    modifiers.reduce((sum, modifier) => sum + modifier.additionalPrice, 0)
  )
  const finalUnitPrice = calculateMenuItemUnitPrice(basePrice, variant, modifiers)
  const finalTotalPrice = calculateFinalMenuItemPrice(basePrice, variant, modifiers, quantity)

  return {
    baseUnitPrice,
    modifiersUnitPrice,
    finalUnitPrice,
    finalTotalPrice,
    taxPercent,
    taxTotalPrice: roundMoney(finalTotalPrice * taxPercent / 100),
  }
}

export function validateOrderModifierGroups(
  groups: Array<{
    id: string
    selectionType: 'single' | 'multiple'
    minimumSelections: number
    maximumSelections: number
    isRequired: boolean
  }>,
  selections: OrderLineInput['modifierSelections']
): void {
  const selectionByGroup = new Map<string, string[]>()
  for (const selection of selections) {
    if (selectionByGroup.has(selection.groupId) || new Set(selection.modifierIds).size !== selection.modifierIds.length) {
      throw new DiningError('Duplicate modifier selection', 400)
    }
    selectionByGroup.set(selection.groupId, selection.modifierIds)
  }

  const knownGroupIds = new Set(groups.map((group) => group.id))
  if ([...selectionByGroup.keys()].some((groupId) => !knownGroupIds.has(groupId))) {
    throw new DiningError('Modifier group is not assigned to this menu item', 400)
  }

  try {
    for (const group of groups) {
      const selectedCount = selectionByGroup.get(group.id)?.length ?? 0
      validateModifierSelections(
        group.selectionType,
        Math.max(group.minimumSelections, group.isRequired ? 1 : 0),
        group.maximumSelections,
        selectedCount
      )
    }
  } catch (error) {
    throw new DiningError(error instanceof Error ? error.message : 'Invalid modifier selection', 400)
  }
}

export function hashOrderRequest(input: OrderLineInput[], guestSessionId: string): string {
  const normalized = {
    guestSessionId,
    items: input.map((item) => ({
      menuItemId: item.menuItemId,
      quantity: item.quantity,
      note: item.note ?? '',
      variantId: item.variantId ?? null,
      modifierSelections: [...item.modifierSelections]
        .map((selection) => ({
          groupId: selection.groupId,
          modifierIds: [...selection.modifierIds].sort(),
        }))
        .sort((left, right) => left.groupId.localeCompare(right.groupId)),
    })),
  }
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
}

export function canTransitionKot(current: string, next: string): boolean {
  return (current === 'queued' && next === 'accepted')
    || (current === 'accepted' && next === 'preparing')
    || (current === 'preparing' && next === 'ready')
}

export function canMarkKotItemReady(ticketStatus: string, itemStatus: string): boolean {
  return ticketStatus === 'preparing' && itemStatus === 'preparing'
}
