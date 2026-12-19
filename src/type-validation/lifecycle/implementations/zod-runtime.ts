import * as z from 'zod';
import type { LifecycleValidatorFactory } from '../shared';

const referencePattern = /^ORD-[0-9]{6}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const skuPattern = /^SKU-[0-9]{2}$/;

export const createValidator: LifecycleValidatorFactory = () => {
  const lineItem = z.strictObject({
    sku: z.string().regex(skuPattern),
    quantity: z.number().int().min(1).max(99),
    unitPriceMinor: z.number().int().min(0).max(1_000_000),
    paid: z.boolean(),
  });
  const order = z.strictObject({
    reference: z.string().regex(referencePattern),
    customer: z.strictObject({
      email: z.string().regex(emailPattern),
      age: z.number().int().min(18).max(120),
    }),
    items: z.array(lineItem).min(1).max(20),
    coupon: z.exactOptional(z.union([z.string(), z.null()])),
    note: z.exactOptional(z.string().max(200)),
  });

  return {
    validate(input) {
      const result = order.safeParse(input);
      return result.success
        ? { accepted: true, output: result.data, errorCount: 0 }
        : { accepted: false, errorCount: result.error.issues.length };
    },
  };
};
