import type { OrderPayload } from '../../contract';
import type { LifecycleValidatorFactory } from '../shared';

export const createValidator: LifecycleValidatorFactory = () => ({
  validate(input) {
    const staticallyTypedOrder = input as OrderPayload;
    return {
      accepted: true,
      output: staticallyTypedOrder,
      errorCount: 0,
    };
  },
});
