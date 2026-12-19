import * as v from 'valibot';
import type { LifecycleValidatorFactory } from '../shared';

const referencePattern = /^ORD-[0-9]{6}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const skuPattern = /^SKU-[0-9]{2}$/;

export const createValidator: LifecycleValidatorFactory = () => {
  const lineItem = v.strictObject({
    sku: v.pipe(v.string(), v.regex(skuPattern)),
    quantity: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(99)),
    unitPriceMinor: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1_000_000)),
    paid: v.boolean(),
  });
  const order = v.strictObject({
    reference: v.pipe(v.string(), v.regex(referencePattern)),
    customer: v.strictObject({
      email: v.pipe(v.string(), v.regex(emailPattern)),
      age: v.pipe(v.number(), v.integer(), v.minValue(18), v.maxValue(120)),
    }),
    items: v.pipe(v.array(lineItem), v.minLength(1), v.maxLength(20)),
    coupon: v.exactOptional(v.union([v.string(), v.null()])),
    note: v.exactOptional(v.pipe(v.string(), v.maxLength(200))),
  });

  return {
    validate(input) {
      const result = v.safeParse(order, input);
      return result.success
        ? { accepted: true, output: result.output, errorCount: 0 }
        : { accepted: false, errorCount: result.issues?.length ?? 0 };
    },
  };
};
