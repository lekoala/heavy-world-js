import { TypeCompiler } from '@sinclair/typebox/compiler';
import type { LifecycleValidatorFactory } from '../shared';
import { createTypeBoxOrderSchema } from './typebox-runtime';

export const createValidator: LifecycleValidatorFactory = () => {
  const schema = createTypeBoxOrderSchema();
  const compiled = TypeCompiler.Compile(schema);
  return {
    validate(input) {
      const accepted = compiled.Check(input);
      if (accepted) {
        return { accepted: true, output: input, errorCount: 0 };
      }
      return {
        accepted: false,
        errorCount: [...compiled.Errors(input)].length,
      };
    },
  };
};
