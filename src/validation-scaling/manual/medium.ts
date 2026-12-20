import type { CustomerValidationInput, ProductValidationInput, ValidationBoundary, ValidationResult } from '../types';
import { arrayCandidate, checkInteger, checkLength, checkPattern, integerCandidate, invalid, objectRecord, stringCandidate, valid } from './helpers';
import { validateOrderInput } from './small';

const customerReferencePattern = /^CUS-[0-9]{6}$/;
const skuPattern = /^SKU-[0-9]{6}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const tagPattern = /^TAG-[A-Z0-9]{4}$/;
const categoryPattern = /^CAT-[A-Z]{3}$/;

export function validateCustomerInput(candidate: unknown): ValidationResult<CustomerValidationInput> {
  const input = objectRecord(candidate);
  const errors: string[] = [];
  const reference = stringCandidate(input.reference);
  const displayName = stringCandidate(input.displayName);
  const contactEmail = stringCandidate(input.contactEmail);
  const creditLimitCents = integerCandidate(input.creditLimitCents);
  checkPattern(errors, reference, customerReferencePattern, 'reference must match CUS-000000');
  checkLength(errors, displayName, 2, 80, 'displayName must contain between 2 and 80 characters');
  checkPattern(errors, contactEmail, emailPattern, 'contactEmail must be a valid email shape');
  checkInteger(errors, creditLimitCents, 0, 1_000_000, 'creditLimitCents must be an integer from 0 through 1000000');
  const rows = arrayCandidate(input.tags);
  if (!Array.isArray(input.tags) || rows.length > 5) {
    errors.push('tags must contain between 0 and 5 rows');
  } else {
    rows.forEach((row, index) => {
      const code = stringCandidate(objectRecord(row).code);
      checkPattern(errors, code, tagPattern, 'code must match TAG-0000', `tags[${index}].`);
    });
  }
  if (errors.length > 0) {
    return invalid(errors);
  }
  return valid(candidate as CustomerValidationInput);
}

export function validateProductInput(candidate: unknown): ValidationResult<ProductValidationInput> {
  const input = objectRecord(candidate);
  const errors: string[] = [];
  const sku = stringCandidate(input.sku);
  const displayName = stringCandidate(input.displayName);
  const unitPriceCents = integerCandidate(input.unitPriceCents);
  const stockQuantity = integerCandidate(input.stockQuantity);
  checkPattern(errors, sku, skuPattern, 'sku must match SKU-000000');
  checkLength(errors, displayName, 2, 80, 'displayName must contain between 2 and 80 characters');
  checkInteger(errors, unitPriceCents, 0, 10_000_000, 'unitPriceCents must be an integer from 0 through 10000000');
  checkInteger(errors, stockQuantity, 0, 100_000, 'stockQuantity must be an integer from 0 through 100000');
  const rows = arrayCandidate(input.categories);
  if (!Array.isArray(input.categories) || rows.length < 1 || rows.length > 4) {
    errors.push('categories must contain between 1 and 4 rows');
  } else {
    rows.forEach((row, index) => {
      const code = stringCandidate(objectRecord(row).code);
      checkPattern(errors, code, categoryPattern, 'code must match CAT-AAA', `categories[${index}].`);
    });
  }
  if (errors.length > 0) {
    return invalid(errors);
  }
  return valid(candidate as ProductValidationInput);
}

export const validators: ValidationBoundary = {
  order: validateOrderInput,
  customer: validateCustomerInput,
  product: validateProductInput,
};
