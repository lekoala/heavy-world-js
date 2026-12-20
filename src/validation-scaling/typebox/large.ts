import { Type } from '@sinclair/typebox';
import { TypeCompiler } from '@sinclair/typebox/compiler';
import type { InvoiceValidationInput, RefundValidationInput, ShipmentValidationInput, ValidationBoundary, ValidationResult } from '../types';
import { validateCompiled } from './helpers';
import { validateCustomerInput, validateProductInput } from './medium';
import { validateOrderInput } from './small';

const shipmentPackageSchema = Type.Object({
  label: Type.String({ pattern: '^PKG-[0-9]{6}$', error: 'label must match PKG-000000' }),
  weightGrams: Type.Integer({ minimum: 1, maximum: 200_000, error: 'weightGrams must be an integer from 1 through 200000' }),
});

const shipmentSchema = Type.Object({
  reference: Type.String({ pattern: '^SHP-[0-9]{6}$', error: 'reference must match SHP-000000' }),
  orderReference: Type.String({ pattern: '^ORD-[0-9]{6}$', error: 'orderReference must match ORD-000000' }),
  carrierName: Type.String({ minLength: 2, maxLength: 40, error: 'carrierName must contain between 2 and 40 characters' }),
  packages: Type.Array(shipmentPackageSchema, { minItems: 1, maxItems: 10, error: 'packages must contain between 1 and 10 rows' }),
});

const refundLineSchema = Type.Object({
  sku: Type.String({ pattern: '^SKU-[0-9]{6}$', error: 'sku must match SKU-000000' }),
  quantity: Type.Integer({ minimum: 1, maximum: 100, error: 'quantity must be an integer from 1 through 100' }),
  amountCents: Type.Integer({ minimum: 1, maximum: 10_000_000, error: 'amountCents must be an integer from 1 through 10000000' }),
});

const refundSchema = Type.Object({
  reference: Type.String({ pattern: '^RFD-[0-9]{6}$', error: 'reference must match RFD-000000' }),
  orderReference: Type.String({ pattern: '^ORD-[0-9]{6}$', error: 'orderReference must match ORD-000000' }),
  reason: Type.String({ minLength: 2, maxLength: 120, error: 'reason must contain between 2 and 120 characters' }),
  lines: Type.Array(refundLineSchema, { minItems: 1, maxItems: 5, error: 'lines must contain between 1 and 5 rows' }),
});

const invoiceLineSchema = Type.Object({
  sku: Type.String({ pattern: '^SKU-[0-9]{6}$', error: 'sku must match SKU-000000' }),
  quantity: Type.Integer({ minimum: 1, maximum: 100, error: 'quantity must be an integer from 1 through 100' }),
  unitPriceCents: Type.Integer({ minimum: 0, maximum: 10_000_000, error: 'unitPriceCents must be an integer from 0 through 10000000' }),
});

const invoiceSchema = Type.Object({
  reference: Type.String({ pattern: '^INV-[0-9]{6}$', error: 'reference must match INV-000000' }),
  customerReference: Type.String({ pattern: '^CUS-[0-9]{6}$', error: 'customerReference must match CUS-000000' }),
  billingEmail: Type.String({ pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$', error: 'billingEmail must be a valid email shape' }),
  dueInDays: Type.Integer({ minimum: 0, maximum: 365, error: 'dueInDays must be an integer from 0 through 365' }),
  lines: Type.Array(invoiceLineSchema, { minItems: 1, maxItems: 10, error: 'lines must contain between 1 and 10 rows' }),
});

const compiledShipment = TypeCompiler.Compile(shipmentSchema);
const compiledRefund = TypeCompiler.Compile(refundSchema);
const compiledInvoice = TypeCompiler.Compile(invoiceSchema);

export function validateShipmentInput(candidate: unknown): ValidationResult<ShipmentValidationInput> {
  return validateCompiled<ShipmentValidationInput>(compiledShipment, candidate, { key: 'packages', minimum: 1, maximum: 10 });
}

export function validateRefundInput(candidate: unknown): ValidationResult<RefundValidationInput> {
  return validateCompiled<RefundValidationInput>(compiledRefund, candidate, { key: 'lines', minimum: 1, maximum: 5 });
}

export function validateInvoiceInput(candidate: unknown): ValidationResult<InvoiceValidationInput> {
  return validateCompiled<InvoiceValidationInput>(compiledInvoice, candidate, { key: 'lines', minimum: 1, maximum: 10 });
}

export const validators: ValidationBoundary = {
  order: validateOrderInput,
  customer: validateCustomerInput,
  product: validateProductInput,
  shipment: validateShipmentInput,
  refund: validateRefundInput,
  invoice: validateInvoiceInput,
};
