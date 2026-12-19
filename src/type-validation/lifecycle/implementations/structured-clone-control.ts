import type { LifecycleValidatorFactory } from '../shared';

export const createValidator: LifecycleValidatorFactory = () => ({
  validate(input) {
    return {
      accepted: true,
      output: structuredClone(input),
      errorCount: 0,
    };
  },
});
