import type { InvoiceValidationInput, RefundValidationInput, ShipmentValidationInput, ValidationBoundary, ValidationResult } from '../types';
import { arrayCandidate, checkInteger, checkLength, checkPattern, integerCandidate, invalid, objectRecord, stringCandidate, valid } from './helpers';
import { validateCustomerInput, validateProductInput } from './medium';
import { validateOrderInput } from './small';

const orderReferencePattern = /^ORD-[0-9]{6}$/;
const customerReferencePattern = /^CUS-[0-9]{6}$/;
const shipmentReferencePattern = /^SHP-[0-9]{6}$/;
const refundReferencePattern = /^RFD-[0-9]{6}$/;
const invoiceReferencePattern = /^INV-[0-9]{6}$/;
const skuPattern = /^SKU-[0-9]{6}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const packageLabelPattern = /^PKG-[0-9]{6}$/;

export function validateShipmentInput(candidate: unknown): ValidationResult<ShipmentValidationInput> {
  const input = objectRecord(candidate);
  const errors: string[] = [];
  const reference = stringCandidate(input.reference);
  const orderReference = stringCandidate(input.orderReference);
  const carrierName = stringCandidate(input.carrierName);
  checkPattern(errors, reference, shipmentReferencePattern, 'reference must match SHP-000000');
  checkPattern(errors, orderReference, orderReferencePattern, 'orderReference must match ORD-000000');
  checkLength(errors, carrierName, 2, 40, 'carrierName must contain between 2 and 40 characters');
  const rows = arrayCandidate(input.packages);
  if (!Array.isArray(input.packages) || rows.length < 1 || rows.length > 10) {
    errors.push('packages must contain between 1 and 10 rows');
  } else {
    rows.forEach((row, index) => {
      const item = objectRecord(row);
      const label = stringCandidate(item.label);
      const weightGrams = integerCandidate(item.weightGrams);
      checkPattern(errors, label, packageLabelPattern, 'label must match PKG-000000', `packages[${index}].`);
      checkInteger(errors, weightGrams, 1, 200_000, 'weightGrams must be an integer from 1 through 200000', `packages[${index}].`);
    });
  }
  if (errors.length > 0) {
    return invalid(errors);
  }
  return valid(candidate as ShipmentValidationInput);
}

export function validateRefundInput(candidate: unknown): ValidationResult<RefundValidationInput> {
  const input = objectRecord(candidate);
  const errors: string[] = [];
  const reference = stringCandidate(input.reference);
  const orderReference = stringCandidate(input.orderReference);
  const reason = stringCandidate(input.reason);
  checkPattern(errors, reference, refundReferencePattern, 'reference must match RFD-000000');
  checkPattern(errors, orderReference, orderReferencePattern, 'orderReference must match ORD-000000');
  checkLength(errors, reason, 2, 120, 'reason must contain between 2 and 120 characters');
  const rows = arrayCandidate(input.lines);
  if (!Array.isArray(input.lines) || rows.length < 1 || rows.length > 5) {
    errors.push('lines must contain between 1 and 5 rows');
  } else {
    rows.forEach((row, index) => {
      const item = objectRecord(row);
      const sku = stringCandidate(item.sku);
      const quantity = integerCandidate(item.quantity);
      const amountCents = integerCandidate(item.amountCents);
      checkPattern(errors, sku, skuPattern, 'sku must match SKU-000000', `lines[${index}].`);
      checkInteger(errors, quantity, 1, 100, 'quantity must be an integer from 1 through 100', `lines[${index}].`);
      checkInteger(errors, amountCents, 1, 10_000_000, 'amountCents must be an integer from 1 through 10000000', `lines[${index}].`);
    });
  }
  if (errors.length > 0) {
    return invalid(errors);
  }
  return valid(candidate as RefundValidationInput);
}

export function validateInvoiceInput(candidate: unknown): ValidationResult<InvoiceValidationInput> {
  const input = objectRecord(candidate);
  const errors: string[] = [];
  const reference = stringCandidate(input.reference);
  const customerReference = stringCandidate(input.customerReference);
  const billingEmail = stringCandidate(input.billingEmail);
  const dueInDays = integerCandidate(input.dueInDays);
  checkPattern(errors, reference, invoiceReferencePattern, 'reference must match INV-000000');
  checkPattern(errors, customerReference, customerReferencePattern, 'customerReference must match CUS-000000');
  checkPattern(errors, billingEmail, emailPattern, 'billingEmail must be a valid email shape');
  checkInteger(errors, dueInDays, 0, 365, 'dueInDays must be an integer from 0 through 365');
  const rows = arrayCandidate(input.lines);
  if (!Array.isArray(input.lines) || rows.length < 1 || rows.length > 10) {
    errors.push('lines must contain between 1 and 10 rows');
  } else {
    rows.forEach((row, index) => {
      const item = objectRecord(row);
      const sku = stringCandidate(item.sku);
      const quantity = integerCandidate(item.quantity);
      const unitPriceCents = integerCandidate(item.unitPriceCents);
      checkPattern(errors, sku, skuPattern, 'sku must match SKU-000000', `lines[${index}].`);
      checkInteger(errors, quantity, 1, 100, 'quantity must be an integer from 1 through 100', `lines[${index}].`);
      checkInteger(errors, unitPriceCents, 0, 10_000_000, 'unitPriceCents must be an integer from 0 through 10000000', `lines[${index}].`);
    });
  }
  if (errors.length > 0) {
    return invalid(errors);
  }
  return valid(candidate as InvoiceValidationInput);
}

export const validators: ValidationBoundary = {
  order: validateOrderInput,
  customer: validateCustomerInput,
  product: validateProductInput,
  shipment: validateShipmentInput,
  refund: validateRefundInput,
  invoice: validateInvoiceInput,
};
