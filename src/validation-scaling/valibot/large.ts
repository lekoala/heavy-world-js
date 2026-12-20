import * as v from 'valibot';
import type { InvoiceValidationInput, RefundValidationInput, ShipmentValidationInput, ValidationBoundary, ValidationResult } from '../types';
import { integerRange, rowArray, stringLength, stringPattern, validateSchema } from './helpers';
import { validateCustomerInput, validateProductInput } from './medium';
import { validateOrderInput } from './small';

const skuMessage = 'sku must match SKU-000000';
const quantityMessage = 'quantity must be an integer from 1 through 100';
const unitPriceMessage = 'unitPriceCents must be an integer from 0 through 10000000';

const shipmentPackageSchema = v.object({
  label: stringPattern(/^PKG-[0-9]{6}$/, 'label must match PKG-000000'),
  weightGrams: integerRange(1, 200_000, 'weightGrams must be an integer from 1 through 200000'),
});

const shipmentSchema = v.object({
  reference: stringPattern(/^SHP-[0-9]{6}$/, 'reference must match SHP-000000'),
  orderReference: stringPattern(/^ORD-[0-9]{6}$/, 'orderReference must match ORD-000000'),
  carrierName: stringLength(2, 40, 'carrierName must contain between 2 and 40 characters'),
  packages: rowArray(shipmentPackageSchema, 1, 10, 'packages must contain between 1 and 10 rows'),
});

const refundLineSchema = v.object({
  sku: stringPattern(/^SKU-[0-9]{6}$/, skuMessage),
  quantity: integerRange(1, 100, quantityMessage),
  amountCents: integerRange(1, 10_000_000, 'amountCents must be an integer from 1 through 10000000'),
});

const refundSchema = v.object({
  reference: stringPattern(/^RFD-[0-9]{6}$/, 'reference must match RFD-000000'),
  orderReference: stringPattern(/^ORD-[0-9]{6}$/, 'orderReference must match ORD-000000'),
  reason: stringLength(2, 120, 'reason must contain between 2 and 120 characters'),
  lines: rowArray(refundLineSchema, 1, 5, 'lines must contain between 1 and 5 rows'),
});

const invoiceLineSchema = v.object({
  sku: stringPattern(/^SKU-[0-9]{6}$/, skuMessage),
  quantity: integerRange(1, 100, quantityMessage),
  unitPriceCents: integerRange(0, 10_000_000, unitPriceMessage),
});

const invoiceSchema = v.object({
  reference: stringPattern(/^INV-[0-9]{6}$/, 'reference must match INV-000000'),
  customerReference: stringPattern(/^CUS-[0-9]{6}$/, 'customerReference must match CUS-000000'),
  billingEmail: stringPattern(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'billingEmail must be a valid email shape'),
  dueInDays: integerRange(0, 365, 'dueInDays must be an integer from 0 through 365'),
  lines: rowArray(invoiceLineSchema, 1, 10, 'lines must contain between 1 and 10 rows'),
});

export function validateShipmentInput(candidate: unknown): ValidationResult<ShipmentValidationInput> {
  return validateSchema<ShipmentValidationInput>(shipmentSchema, candidate, { key: 'packages', minimum: 1, maximum: 10 });
}

export function validateRefundInput(candidate: unknown): ValidationResult<RefundValidationInput> {
  return validateSchema<RefundValidationInput>(refundSchema, candidate, { key: 'lines', minimum: 1, maximum: 5 });
}

export function validateInvoiceInput(candidate: unknown): ValidationResult<InvoiceValidationInput> {
  return validateSchema<InvoiceValidationInput>(invoiceSchema, candidate, { key: 'lines', minimum: 1, maximum: 10 });
}

export const validators: ValidationBoundary = {
  order: validateOrderInput,
  customer: validateCustomerInput,
  product: validateProductInput,
  shipment: validateShipmentInput,
  refund: validateRefundInput,
  invoice: validateInvoiceInput,
};
