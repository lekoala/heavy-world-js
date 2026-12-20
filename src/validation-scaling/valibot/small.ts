import * as v from 'valibot';
import type { OrderValidationInput, ValidationBoundary, ValidationResult } from '../types';
import { integerRange, rowArray, stringLength, stringPattern, validateSchema } from './helpers';

const skuMessage = 'sku must match SKU-000000';
const quantityMessage = 'quantity must be an integer from 1 through 100';
const unitPriceMessage = 'unitPriceCents must be an integer from 0 through 10000000';

const orderItemSchema = v.object({
  sku: stringPattern(/^SKU-[0-9]{6}$/, skuMessage),
  quantity: integerRange(1, 100, quantityMessage),
  unitPriceCents: integerRange(0, 10_000_000, unitPriceMessage),
});

const orderSchema = v.object({
  reference: stringPattern(/^ORD-[0-9]{6}$/, 'reference must match ORD-000000'),
  customerName: stringLength(2, 80, 'customerName must contain between 2 and 80 characters'),
  customerEmail: stringPattern(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'customerEmail must be a valid email shape'),
  items: rowArray(orderItemSchema, 1, 5, 'items must contain between 1 and 5 rows'),
});

export function validateOrderInput(candidate: unknown): ValidationResult<OrderValidationInput> {
  return validateSchema<OrderValidationInput>(orderSchema, candidate, { key: 'items', minimum: 1, maximum: 5 });
}

export const validators: ValidationBoundary = {
  order: validateOrderInput,
};
