import { Type } from '@sinclair/typebox';
import { TypeCompiler } from '@sinclair/typebox/compiler';
import type { OrderValidationInput, ValidationBoundary, ValidationResult } from '../types';
import { validateCompiled } from './helpers';

const orderItemSchema = Type.Object({
  sku: Type.String({ pattern: '^SKU-[0-9]{6}$', error: 'sku must match SKU-000000' }),
  quantity: Type.Integer({ minimum: 1, maximum: 100, error: 'quantity must be an integer from 1 through 100' }),
  unitPriceCents: Type.Integer({ minimum: 0, maximum: 10_000_000, error: 'unitPriceCents must be an integer from 0 through 10000000' }),
});

const orderSchema = Type.Object({
  reference: Type.String({ pattern: '^ORD-[0-9]{6}$', error: 'reference must match ORD-000000' }),
  customerName: Type.String({ minLength: 2, maxLength: 80, error: 'customerName must contain between 2 and 80 characters' }),
  customerEmail: Type.String({ pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$', error: 'customerEmail must be a valid email shape' }),
  items: Type.Array(orderItemSchema, { minItems: 1, maxItems: 5, error: 'items must contain between 1 and 5 rows' }),
});

const compiledOrder = TypeCompiler.Compile(orderSchema);

export function validateOrderInput(candidate: unknown): ValidationResult<OrderValidationInput> {
  return validateCompiled<OrderValidationInput>(compiledOrder, candidate, { key: 'items', minimum: 1, maximum: 5 });
}

export const validators: ValidationBoundary = {
  order: validateOrderInput,
};
