import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { canonicalize, isPlainRecord } from './canonical';
import { corpusCases, targetContract } from './contract';
import { validators, type ValidationRun } from './validators';

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function outputPath(): string {
  const index = process.argv.indexOf('--output');
  if (index >= 0 && process.argv[index + 1]) {
    return process.argv[index + 1] as string;
  }
  return 'benchmarks/results/type-validation-t1.json';
}

function identityFacts(input: unknown, output: unknown): Record<string, boolean | null> {
  const inputRecord = isPlainRecord(input) ? input : null;
  const outputRecord = isPlainRecord(output) ? output : null;
  const inputItems = inputRecord && Array.isArray(inputRecord.items) ? inputRecord.items : null;
  const outputItems = outputRecord && Array.isArray(outputRecord.items) ? outputRecord.items : null;
  return {
    rootSameReference: output === input,
    customerSameReference: inputRecord && outputRecord ? outputRecord.customer === inputRecord.customer : null,
    itemsArraySameReference: inputItems && outputItems ? outputItems === inputItems : null,
    firstItemSameReference: inputItems && outputItems && inputItems.length > 0 && outputItems.length > 0 ? outputItems[0] === inputItems[0] : null,
    rootFrozen: outputRecord ? Object.isFrozen(outputRecord) : null,
    customerFrozen: outputRecord && isPlainRecord(outputRecord.customer) ? Object.isFrozen(outputRecord.customer) : null,
    itemsArrayFrozen: outputItems ? Object.isFrozen(outputItems) : null,
    firstItemFrozen: outputItems && outputItems.length > 0 && isPlainRecord(outputItems[0]) ? Object.isFrozen(outputItems[0]) : null,
  };
}

function summarizeThrown(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  return String(error);
}

const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const validatorResults = validators.map((validator) => {
  const cases = corpusCases.map((corpusCase) => {
    const input = structuredClone(corpusCase.input) as unknown;
    const inputBeforeCanonical = canonicalize(input);
    let run: ValidationRun;
    let threw: string | null = null;
    try {
      run = validator.validate(input);
    } catch (error) {
      threw = summarizeThrown(error);
      run = { accepted: false, errors: [], errorCount: 0 };
    }

    const inputAfterCanonical = canonicalize(input);
    const inputMutated = inputAfterCanonical !== inputBeforeCanonical;
    const outputCanonical = run.accepted && run.output !== undefined ? canonicalize(run.output) : null;
    const outputDigest = outputCanonical === null ? null : sha256(outputCanonical);
    const outputDeepEqualInput = outputCanonical === null ? null : outputCanonical === inputBeforeCanonical;

    return {
      caseId: corpusCase.id,
      category: corpusCase.category,
      probes: corpusCase.probes,
      expectedAccepted: corpusCase.expectedAccepted,
      inputDomain: corpusCase.inputDomain,
      inputCanonical: inputBeforeCanonical,
      inputDigest: sha256(inputBeforeCanonical),
      accepted: run.accepted,
      agreesWithTarget: run.accepted === corpusCase.expectedAccepted,
      threw,
      errorCount: run.errorCount,
      errors: run.errors,
      inputMutated,
      outputCanonical,
      outputDigest,
      outputDeepEqualInput,
      identity: run.accepted ? identityFacts(input, run.output) : null,
    };
  });

  const falseAccepts = cases.filter((entry) => entry.accepted && !entry.expectedAccepted).map((entry) => entry.caseId);
  const falseRejects = cases.filter((entry) => !entry.accepted && entry.expectedAccepted).map((entry) => entry.caseId);
  const positiveCases = cases.filter((entry) => entry.expectedAccepted && entry.accepted && entry.identity !== null);
  const identitySummary = {
    rootSameReference: Object.fromEntries(positiveCases.map((entry) => [entry.caseId, entry.identity?.rootSameReference ?? null])),
    customerSameReference: Object.fromEntries(positiveCases.map((entry) => [entry.caseId, entry.identity?.customerSameReference ?? null])),
    itemsArraySameReference: Object.fromEntries(positiveCases.map((entry) => [entry.caseId, entry.identity?.itemsArraySameReference ?? null])),
    firstItemSameReference: Object.fromEntries(positiveCases.map((entry) => [entry.caseId, entry.identity?.firstItemSameReference ?? null])),
    rootFrozen: Object.fromEntries(positiveCases.map((entry) => [entry.caseId, entry.identity?.rootFrozen ?? null])),
    customerFrozen: Object.fromEntries(positiveCases.map((entry) => [entry.caseId, entry.identity?.customerFrozen ?? null])),
    itemsArrayFrozen: Object.fromEntries(positiveCases.map((entry) => [entry.caseId, entry.identity?.itemsArrayFrozen ?? null])),
    firstItemFrozen: Object.fromEntries(positiveCases.map((entry) => [entry.caseId, entry.identity?.firstItemFrozen ?? null])),
  };

  return {
    validator: {
      id: validator.id,
      library: validator.library,
      version: validator.version,
      role: validator.role,
      strategy: validator.strategy,
      declaredBehavior: validator.declaredBehavior,
    },
    summary: {
      caseCount: cases.length,
      targetAgreementCount: cases.filter((entry) => entry.agreesWithTarget).length,
      falseAccepts,
      falseRejects,
      inputMutationCases: cases.filter((entry) => entry.inputMutated).map((entry) => entry.caseId),
      thrownCases: cases.filter((entry) => entry.threw !== null).map((entry) => entry.caseId),
      acceptedOutputNotDeepEqualCases: cases.filter((entry) => entry.accepted && entry.outputDeepEqualInput !== true).map((entry) => entry.caseId),
      positiveIdentity: identitySummary,
    },
    cases,
  };
});

const pairComparisons = [];
for (let leftIndex = 0; leftIndex < validatorResults.length; leftIndex += 1) {
  for (let rightIndex = leftIndex + 1; rightIndex < validatorResults.length; rightIndex += 1) {
    const left = validatorResults[leftIndex];
    const right = validatorResults[rightIndex];
    if (!left || !right) {
      continue;
    }
    const acceptanceDifferences = [];
    const outputDifferences = [];
    for (const caseEntry of corpusCases) {
      const leftCase = left.cases.find((entry) => entry.caseId === caseEntry.id);
      const rightCase = right.cases.find((entry) => entry.caseId === caseEntry.id);
      if (!leftCase || !rightCase) {
        continue;
      }
      if (leftCase.accepted !== rightCase.accepted) {
        acceptanceDifferences.push(caseEntry.id);
      }
      if (leftCase.accepted && rightCase.accepted && leftCase.outputDigest !== rightCase.outputDigest) {
        outputDifferences.push(caseEntry.id);
      }
    }
    pairComparisons.push({
      pair: [left.validator.id, right.validator.id],
      acceptanceDifferenceCount: acceptanceDifferences.length,
      acceptanceDifferences,
      acceptedOutputDifferenceCount: outputDifferences.length,
      acceptedOutputDifferences: outputDifferences,
    });
  }
}

const artifact = {
  experiment: 'type-validation-economics',
  probe: 't1-contract-equivalence',
  evidenceLevel: 1,
  generatedAt: new Date().toISOString(),
  platform: {
    arch: process.arch,
    platform: process.platform,
    release: process.platform === 'linux' ? readFileSync('/proc/sys/kernel/osrelease', 'utf8').trim() : process.platform,
  },
  runtime: {
    runner: 'bun-direct-typescript',
    bun: typeof Bun !== 'undefined' ? Bun.version : null,
  },
  dependencies: packageJson.dependencies ?? {},
  targetContract,
  corpus: corpusCases.map((entry) => ({
    id: entry.id,
    category: entry.category,
    probes: entry.probes,
    expectedAccepted: entry.expectedAccepted,
    inputDomain: entry.inputDomain,
    inputCanonical: canonicalize(entry.input),
  })),
  validatorResults,
  pairComparisons,
  methodology: {
    performanceBenchmark: false,
    reason: 'T1 establishes contract equivalence before timing comparisons; no throughput or latency conclusion is drawn here',
    errorCaptureLimitPerCase: 8,
    identityMeaning: 'identity is measured as object-reference preservation and is not prescribed by the target contract',
    inputDomainMeaning: 'json means the value is representable as JSON data; javascript-object means the corpus value relies on JavaScript-only semantics such as present undefined. JSON parsing also does not preserve shared object identity.',
    mutationDetection: 'canonical before/after comparison on this acyclic corpus; prototype, property-descriptor and temporary restored mutations are outside the detector contract',
  },
};

const destination = outputPath();
mkdirSync(dirname(destination), { recursive: true });
writeFileSync(destination, `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${destination}`);
