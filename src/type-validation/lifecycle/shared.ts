import { corpusCases } from '../contract';

export interface LifecycleValidationResult {
  accepted: boolean;
  output?: unknown;
  errorCount: number;
}

export interface LifecycleValidator {
  validate(input: unknown): LifecycleValidationResult;
}

export type LifecycleValidatorFactory = () => LifecycleValidator;

export interface LifecycleImplementationMetadata {
  id: string;
  strategy: string;
  lifecyclePlacement: string;
}

function caseInput(id: string): unknown {
  const corpusCase = corpusCases.find((entry) => entry.id === id);
  if (corpusCase === undefined) {
    throw new Error(`missing lifecycle corpus case: ${id}`);
  }
  return corpusCase.input;
}

export const validCaseJson = JSON.stringify(caseInput('valid-complete'));
export const invalidCaseJson = JSON.stringify(caseInput('unknown-root-property'));

export const correctnessCases = corpusCases.map((corpusCase) => ({
  id: corpusCase.id,
  input: corpusCase.input,
  expectedAccepted: corpusCase.expectedAccepted,
  inputDomain: corpusCase.inputDomain,
}));
