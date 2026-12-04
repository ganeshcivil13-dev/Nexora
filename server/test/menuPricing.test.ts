import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateComboTotal,
  calculateFinalMenuItemPrice,
  calculateMenuItemUnitPrice,
  validateModifierSelections,
} from '../src/menu/pricing.js'

test('variant and modifier prices produce an accurate unit and total price', () => {
  const unit = calculateMenuItemUnitPrice(
    100,
    { id: 'variant-1', nameTa: 'சிறியது', nameEn: 'Large', price: 140 },
    [{ id: 'modifier-1', nameTa: 'சீஸ்', nameEn: 'Cheese', additionalPrice: 25 }]
  )

  assert.equal(unit, 165)
  assert.equal(calculateFinalMenuItemPrice(
    100,
    { id: 'variant-1', nameTa: 'சிறியது', nameEn: 'Large', price: 140 },
    [{ id: 'modifier-1', nameTa: 'சீஸ்', nameEn: 'Cheese', additionalPrice: 25 }],
    3
  ), 495)
})

test('negative variant or modifier prices are rejected', () => {
  assert.throws(
    () => calculateMenuItemUnitPrice(100, { id: 'variant-1', nameTa: 'Small', nameEn: 'Small', price: -1 }, []),
    /Variant price/
  )
  assert.throws(
    () => calculateMenuItemUnitPrice(100, null, [
      { id: 'modifier-1', nameTa: 'Extra', nameEn: 'Extra', additionalPrice: -5 },
    ]),
    /Modifier price/
  )
})

test('single and multiple modifier selection limits are enforced', () => {
  assert.doesNotThrow(() => validateModifierSelections('single', 1, 1, 1))
  assert.throws(
    () => validateModifierSelections('single', 0, 1, 2),
    /Maximum modifier selections/
  )
  assert.throws(
    () => validateModifierSelections('multiple', 2, 3, 1),
    /Minimum modifier selections/
  )
  assert.throws(
    () => validateModifierSelections('multiple', 2, 1, 1),
    /Minimum selections/
  )
})

test('combo totals include quantities and round to two decimal places', () => {
  assert.equal(calculateComboTotal([
    { unitPrice: 120.25, quantity: 2 },
    { unitPrice: 75.5, quantity: 1 },
  ]), 316)

  assert.throws(
    () => calculateComboTotal([{ unitPrice: 100, quantity: 0 }]),
    /positive integers/
  )
})

test('quantity must be a positive integer', () => {
  assert.throws(
    () => calculateFinalMenuItemPrice(100, null, [], 1.5),
    /positive integer/
  )
})
