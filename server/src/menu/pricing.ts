export type ModifierSelection = {
  id: string
  nameTa: string
  nameEn: string
  additionalPrice: number
}

export type VariantSelection = {
  id: string
  nameTa: string
  nameEn: string
  price: number
} | null

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) throw new Error('Invalid monetary value')
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function calculateMenuItemUnitPrice(
  basePrice: number,
  variant: VariantSelection,
  modifiers: ModifierSelection[]
): number {
  if (basePrice < 0) throw new Error('Base price cannot be negative')
  if (variant && variant.price < 0) throw new Error('Variant price cannot be negative')
  if (modifiers.some((modifier) => modifier.additionalPrice < 0)) {
    throw new Error('Modifier price cannot be negative')
  }
  const modifierTotal = modifiers.reduce(
    (total, modifier) => total + modifier.additionalPrice,
    0
  )
  return roundMoney((variant?.price ?? basePrice) + modifierTotal)
}

export function calculateFinalMenuItemPrice(
  basePrice: number,
  variant: VariantSelection,
  modifiers: ModifierSelection[],
  quantity: number
): number {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new Error('Quantity must be a positive integer')
  }
  return roundMoney(calculateMenuItemUnitPrice(basePrice, variant, modifiers) * quantity)
}

export function validateModifierSelections(
  selectionType: 'single' | 'multiple',
  minimumSelections: number,
  maximumSelections: number,
  selectedCount: number
): void {
  if (!Number.isInteger(minimumSelections) || minimumSelections < 0) {
    throw new Error('Invalid minimum selections')
  }
  if (!Number.isInteger(maximumSelections) || maximumSelections < 1) {
    throw new Error('Invalid maximum selections')
  }
  if (selectionType === 'single' && maximumSelections !== 1) {
    throw new Error('Single-selection groups must have a maximum of one')
  }
  if (minimumSelections > maximumSelections) {
    throw new Error('Minimum selections cannot exceed maximum selections')
  }
  if (selectedCount < minimumSelections) {
    throw new Error('Minimum modifier selections were not met')
  }
  if (selectedCount > maximumSelections) {
    throw new Error('Maximum modifier selections exceeded')
  }
}

export function calculateComboTotal(
  items: Array<{ unitPrice: number; quantity: number }>
): number {
  if (items.some((item) => item.quantity < 1 || !Number.isInteger(item.quantity))) {
    throw new Error('Combo quantities must be positive integers')
  }
  if (items.some((item) => item.unitPrice < 0)) {
    throw new Error('Combo item prices cannot be negative')
  }
  return roundMoney(items.reduce(
    (total, item) => total + item.unitPrice * item.quantity,
    0
  ))
}
