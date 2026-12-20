import * as v from 'valibot';
import type { CustomerValidationInput, ProductValidationInput, ValidationBoundary, ValidationResult } from '../types';
import { integerRange, rowArray, stringLength, stringPattern, validateSchema } from './helpers';
import { validateOrderInput } from './small';

const customerTagSchema = v.object({
  code: stringPattern(/^TAG-[A-Z0-9]{4}$/, 'code must match TAG-0000'),
});

const customerSchema = v.object({
  reference: stringPattern(/^CUS-[0-9]{6}$/, 'reference must match CUS-000000'),
  displayName: stringLength(2, 80, 'displayName must contain between 2 and 80 characters'),
  contactEmail: stringPattern(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'contactEmail must be a valid email shape'),
  creditLimitCents: integerRange(0, 1_000_000, 'creditLimitCents must be an integer from 0 through 1000000'),
  tags: rowArray(customerTagSchema, 0, 5, 'tags must contain between 0 and 5 rows'),
});

const productCategorySchema = v.object({
  code: stringPattern(/^CAT-[A-Z]{3}$/, 'code must match CAT-AAA'),
});

const productSchema = v.object({
  sku: stringPattern(/^SKU-[0-9]{6}$/, 'sku must match SKU-000000'),
  displayName: stringLength(2, 80, 'displayName must contain between 2 and 80 characters'),
  unitPriceCents: integerRange(0, 10_000_000, 'unitPriceCents must be an integer from 0 through 10000000'),
  stockQuantity: integerRange(0, 100_000, 'stockQuantity must be an integer from 0 through 100000'),
  categories: rowArray(productCategorySchema, 1, 4, 'categories must contain between 1 and 4 rows'),
});

export function validateCustomerInput(candidate: unknown): ValidationResult<CustomerValidationInput> {
  return validateSchema<CustomerValidationInput>(customerSchema, candidate, { key: 'tags', minimum: 0, maximum: 5 });
}

export function validateProductInput(candidate: unknown): ValidationResult<ProductValidationInput> {
  return validateSchema<ProductValidationInput>(productSchema, candidate, { key: 'categories', minimum: 1, maximum: 4 });
}

export const validators: ValidationBoundary = {
  order: validateOrderInput,
  customer: validateCustomerInput,
  product: validateProductInput,
};
