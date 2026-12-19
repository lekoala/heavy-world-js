import {
  correctnessCases,
  invalidCaseJson,
  validCaseJson,
  type LifecycleImplementationMetadata,
  type LifecycleValidator,
  type LifecycleValidatorFactory,
} from './shared';

function integerEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function elapsedMs(started: number): number {
  return performance.now() - started;
}

function validateOnce(validator: LifecycleValidator, input: unknown): number {
  const result = validator.validate(input);
  return result.accepted ? 1 : result.errorCount + 2;
}

function measureLoop(validator: LifecycleValidator, input: unknown, iterations: number): { totalMs: number; checksum: number } {
  let checksum = 0;
  const started = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    checksum = (checksum + validateOnce(validator, input)) % 1_000_000_007;
  }
  return { totalMs: elapsedMs(started), checksum };
}

async function profileCall<T>(label: string, callback: () => T): Promise<{ value: T; profile: unknown }> {
  try {
    const jsc = await import('bun:jsc') as { profile?: (callback: () => unknown, sampleIntervalMicroseconds?: number) => unknown };
    if (typeof jsc.profile !== 'function') {
      return { value: callback(), profile: { label, available: false, reason: 'bun:jsc profile is not a function' } };
    }
    let value!: T;
    const result = jsc.profile(() => {
      value = callback();
    }, 100);
    return { value, profile: { label, available: true, result } };
  } catch (error) {
    return {
      value: callback(),
      profile: {
        label,
        available: false,
        reason: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

export async function runLifecycleMain(
  metadata: LifecycleImplementationMetadata,
  createValidator: LifecycleValidatorFactory,
): Promise<void> {
  const mode = process.env.LIFECYCLE_MODE ?? 'measure';
  const preparationStarted = performance.now();
  let validator = createValidator();
  const schemaPrepareMs = elapsedMs(preparationStarted);
  const startupMemory = process.memoryUsage();

  if (mode === 'startup') {
    process.stdout.write(`${JSON.stringify({
      implementation: metadata.id,
      mode,
      schemaPrepareMs,
      memory: startupMemory,
    })}\n`);
    return;
  }

  if (mode === 'correctness') {
    const results = correctnessCases.map((corpusCase) => {
      try {
        const result = validator.validate(structuredClone(corpusCase.input));
        return {
          id: corpusCase.id,
          inputDomain: corpusCase.inputDomain,
          expectedAccepted: corpusCase.expectedAccepted,
          accepted: result.accepted,
          matchesExpected: result.accepted === corpusCase.expectedAccepted,
          errorCount: result.errorCount,
        };
      } catch (error) {
        return {
          id: corpusCase.id,
          inputDomain: corpusCase.inputDomain,
          expectedAccepted: corpusCase.expectedAccepted,
          accepted: null,
          matchesExpected: false,
          threw: error instanceof Error ? error.message : String(error),
        };
      }
    });
    process.stdout.write(`${JSON.stringify({
      implementation: metadata.id,
      mode,
      schemaPrepareMs,
      inputDomainMeaning: 'correctness uses the T1 JavaScript object corpus; JSON-domain cases are representable as JSON and javascript-object cases include present undefined',
      results,
    })}\n`);
    return;
  }

  const validInput: unknown = JSON.parse(validCaseJson);
  const invalidInput: unknown = JSON.parse(invalidCaseJson);

  if (mode === 'first-invalid') {
    const firstInvalidStarted = performance.now();
    const firstInvalidResult = validator.validate(invalidInput);
    const firstInvalidMs = elapsedMs(firstInvalidStarted);

    const warmupIterations = integerEnv('LIFECYCLE_WARMUP_ITERATIONS', 1_000);
    const measuredIterations = integerEnv('LIFECYCLE_MEASURED_ITERATIONS', 20_000);
    const warmupValid = measureLoop(validator, validInput, warmupIterations);
    const warmValid = measureLoop(validator, validInput, measuredIterations);
    const warmupInvalid = measureLoop(validator, invalidInput, warmupIterations);
    const warmInvalid = measureLoop(validator, invalidInput, measuredIterations);

    process.stdout.write(`${JSON.stringify({
      implementation: metadata.id,
      mode,
      schemaPrepareMs,
      first: {
        accepted: firstInvalidResult.accepted,
        errorCount: firstInvalidResult.errorCount,
        ms: firstInvalidMs,
      },
      inputMeaning: 'unknown-root-property is a JSON-compatible T1 corpus input serialized then parsed once in this process; this is the first validation performed by the prepared validator',
      warm: {
        iterations: measuredIterations,
        warmupIterations,
        valid: {
          ...warmValid,
          nsPerValidation: warmValid.totalMs * 1_000_000 / measuredIterations,
        },
        invalid: {
          ...warmInvalid,
          nsPerValidation: warmInvalid.totalMs * 1_000_000 / measuredIterations,
        },
        warmupChecksum: warmupValid.checksum + warmupInvalid.checksum,
      },
      memory: process.memoryUsage(),
    })}\n`);
    return;
  }

  if (mode === 'profile') {
    const prepared = await profileCall('schema-preparation', () => createValidator());
    validator = prepared.value;
    const firstValid = await profileCall('first-valid-validation', () => validator.validate(validInput));
    const firstInvalid = await profileCall('invalid-validation-after-first-valid', () => validator.validate(invalidInput));
    const warmIterations = integerEnv('LIFECYCLE_PROFILE_WARM_ITERATIONS', 20_000);
    const warmValid = await profileCall('warm-valid-loop', () => measureLoop(validator, validInput, warmIterations));
    const warmInvalid = await profileCall('warm-invalid-loop', () => measureLoop(validator, invalidInput, warmIterations));
    process.stdout.write(`${JSON.stringify({
      implementation: metadata.id,
      mode,
      profiles: [
        prepared.profile,
        firstValid.profile,
        firstInvalid.profile,
        warmValid.profile,
        warmInvalid.profile,
      ],
      observedValues: {
        firstValidAccepted: firstValid.value.accepted,
        firstInvalidAccepted: firstInvalid.value.accepted,
        warmValid: warmValid.value,
        warmInvalid: warmInvalid.value,
      },
      sampling: 'bun:jsc.profile at 100 microseconds; sampled CPU profiles can miss short operations and are observation runs, not the uninstrumented timing measurements',
    })}\n`);
    return;
  }

  const firstValidStarted = performance.now();
  const firstValidResult = validator.validate(validInput);
  const firstValidMs = elapsedMs(firstValidStarted);

  const firstInvalidStarted = performance.now();
  const firstInvalidResult = validator.validate(invalidInput);
  const firstInvalidMs = elapsedMs(firstInvalidStarted);

  const warmupIterations = integerEnv('LIFECYCLE_WARMUP_ITERATIONS', 1_000);
  const measuredIterations = integerEnv('LIFECYCLE_MEASURED_ITERATIONS', 20_000);
  const warmupValid = measureLoop(validator, validInput, warmupIterations);
  const warmValid = measureLoop(validator, validInput, measuredIterations);
  const warmupInvalid = measureLoop(validator, invalidInput, warmupIterations);
  const warmInvalid = measureLoop(validator, invalidInput, measuredIterations);

  process.stdout.write(`${JSON.stringify({
    implementation: metadata.id,
    mode: 'measure',
    schemaPrepareMs,
    inputMeaning: 'valid-complete and unknown-root-property are JSON-compatible T1 corpus inputs serialized then parsed once in this process; warm validation reuses those object graphs and excludes JSON parsing',
    first: {
      valid: {
        accepted: firstValidResult.accepted,
        errorCount: firstValidResult.errorCount,
        ms: firstValidMs,
      },
    },
    afterFirstValid: {
      invalid: {
        accepted: firstInvalidResult.accepted,
        errorCount: firstInvalidResult.errorCount,
        ms: firstInvalidMs,
      },
    },
    warm: {
      iterations: measuredIterations,
      warmupIterations,
      valid: {
        ...warmValid,
        nsPerValidation: warmValid.totalMs * 1_000_000 / measuredIterations,
      },
      invalid: {
        ...warmInvalid,
        nsPerValidation: warmInvalid.totalMs * 1_000_000 / measuredIterations,
      },
      warmupChecksum: warmupValid.checksum + warmupInvalid.checksum,
    },
    memory: process.memoryUsage(),
  })}\n`);
}
