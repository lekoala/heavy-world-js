import type { OrderValidationInput, ValidationBoundary, ValidationResult } from '../types';
import { arrayCandidate, checkInteger, checkLength, checkPattern, integerCandidate, invalid, objectRecord, stringCandidate, valid } from './helpers';

const orderReferencePattern = /^ORD-[0-9]{6}$/;
const skuPattern = /^SKU-[0-9]{6}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function validateOrderInput(candidate: unknown): ValidationResult<OrderValidationInput> {
  const input = objectRecord(candidate);
  const errors: string[] = [];
  const reference = stringCandidate(input.reference);
  const customerName = stringCandidate(input.customerName);
  const customerEmail = stringCandidate(input.customerEmail);
  checkPattern(errors, reference, orderReferencePattern, 'reference must match ORD-000000');
  checkLength(errors, customerName, 2, 80, 'customerName must contain between 2 and 80 characters');
  checkPattern(errors, customerEmail, emailPattern, 'customerEmail must be a valid email shape');
  const rows = arrayCandidate(input.items);
  if (rows.length < 1 || rows.length > 5) {
    errors.push('items must contain between 1 and 5 rows');
  } else {
    rows.forEach((row, index) => {
      const item = objectRecord(row);
      const sku = stringCandidate(item.sku);
      const quantity = integerCandidate(item.quantity);
      const unitPriceCents = integerCandidate(item.unitPriceCents);
      const prefix = `items[${index}].`;
      checkPattern(errors, sku, skuPattern, 'sku must match SKU-000000', prefix);
      checkInteger(errors, quantity, 1, 100, 'quantity must be an integer from 1 through 100', prefix);
      checkInteger(errors, unitPriceCents, 0, 10_000_000, 'unitPriceCents must be an integer from 0 through 10000000', prefix);
    });
  }
  if (errors.length > 0) {
    return invalid(errors);
  }
  return valid(candidate as OrderValidationInput);
}

export const validators: ValidationBoundary = {
  order: validateOrderInput,
};
