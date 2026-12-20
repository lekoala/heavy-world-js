import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { invalidCases, scaleForms, validInputs } from '../src/validation-scaling/catalog';
import type { ValidationBoundary, ValidationScaleName } from '../src/validation-scaling/types';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ci = process.argv.includes('--ci');
const artifactArgument = process.argv.includes('--artifact')
  ? process.argv[process.argv.indexOf('--artifact') + 1]
  : join(root, `benchmarks/results/${ci ? 'ci-' : ''}validation-scaling-economics.json`);
if (!artifactArgument) {
  throw new Error('artifact path is required');
}

const variants = ['manual', 'typebox', 'valibot'] as const;
type VariantName = typeof variants[number];
const scales: ValidationScaleName[] = ['small', 'medium', 'large'];
const externalImports: Record<VariantName, string[]> = {
  manual: [],
  typebox: ['@sinclair/typebox'],
  valibot: ['valibot'],
};
const packageManifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function percentile(values: number[], fraction: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))]!;
}

function surfaceFiles(variant: VariantName, scale: ValidationScaleName): string[] {
  const names = scale === 'small'
    ? ['helpers.ts', 'small.ts']
    : scale === 'medium'
      ? ['helpers.ts', 'small.ts', 'medium.ts']
      : ['helpers.ts', 'small.ts', 'medium.ts', 'large.ts'];
  return names.map((name) => `src/validation-scaling/${variant}/${name}`);
}

function countLines(path: string): { physicalLines: number; nonblankNonCommentLines: number } {
  const text = readFileSync(path, 'utf8');
  const lines = text.length === 0 ? [] : text.split('\n').slice(0, text.endsWith('\n') ? -1 : undefined);
  return {
    physicalLines: lines.length,
    nonblankNonCommentLines: lines.filter((line) => line.trim() !== '' && !line.trim().startsWith('//')).length,
  };
}

function directoryBytes(path: string): number {
  let total = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) {
      total += directoryBytes(child);
    } else if (entry.isFile()) {
      total += statSync(child).size;
    }
  }
  return total;
}

function dependencyBytes(packages: string[]): number {
  return packages.reduce((total, packageName) => total + directoryBytes(join(root, 'node_modules', packageName)), 0);
}

async function loadBoundary(variant: VariantName, scale: ValidationScaleName): Promise<ValidationBoundary> {
  const module = await import(join(root, 'src/validation-scaling', variant, `${scale}.ts`));
  return module.validators as ValidationBoundary;
}

function assertDeepEqual(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function checkCorrectness(variant: VariantName, scale: ValidationScaleName, boundary: ValidationBoundary) {
  const forms = scaleForms[scale];
  let validOutputPreservesInputReferenceCount = 0;
  for (const form of forms) {
    const validate = boundary[form];
    if (!validate) {
      throw new Error(`${variant}/${scale} missing validator ${form}`);
    }
    const input = structuredClone(validInputs[form]);
    const result = validate(input);
    if (result.errors.length > 0 || !result.value) {
      throw new Error(`${variant}/${scale}/${form} rejected valid input: ${JSON.stringify(result.errors)}`);
    }
    assertDeepEqual(result.value, validInputs[form], `${variant}/${scale}/${form} valid output`);
    if (result.value === (input as unknown)) {
      validOutputPreservesInputReferenceCount += 1;
    }
  }
  const cases = invalidCases.filter((test) => forms.includes(test.form));
  for (const test of cases) {
    const validate = boundary[test.form];
    if (!validate) {
      throw new Error(`${variant}/${scale} missing validator ${test.form}`);
    }
    const result = validate(structuredClone(test.input));
    assertDeepEqual(result.errors, test.errors, `${variant}/${scale}/${test.id}`);
    if (result.value !== null) {
      throw new Error(`${variant}/${scale}/${test.id} returned a value for invalid input`);
    }
  }
  return { validForms: forms.length, invalidCases: cases.length, validOutputPreservesInputReferenceCount, passed: true };
}

function measureBlock(operation: () => unknown, iterations: number): number {
  const started = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    operation();
  }
  return ((performance.now() - started) * 1000) / iterations;
}

interface RuntimeSummary {
  iterationsPerBlock: number;
  blockCount: number;
  warmupIterations: number;
  blockMeansUs: number[];
  medianUs: number;
  p95BlockMeanUs: number;
  minBlockMeanUs: number;
  maxBlockMeanUs: number;
}

function summarize(samples: number[], iterationsPerBlock: number, blockCount: number, warmupIterations: number): RuntimeSummary {
  return {
    iterationsPerBlock,
    blockCount,
    warmupIterations,
    blockMeansUs: samples,
    medianUs: median(samples),
    p95BlockMeanUs: percentile(samples, 0.95),
    minBlockMeanUs: Math.min(...samples),
    maxBlockMeanUs: Math.max(...samples),
  };
}

function measureRuntime(scale: ValidationScaleName, boundaries: Record<VariantName, ValidationBoundary>) {
  let measurementSink: unknown = null;
  const forms = scaleForms[scale];
  const cases = invalidCases.filter((test) => forms.includes(test.form));
  const iterationsPerBlock = ci ? 250 : 500;
  const blockCount = 60;
  const warmupIterations = ci ? 100 : 500;
  const rotations: VariantName[][] = [
    ['manual', 'typebox', 'valibot'],
    ['manual', 'valibot', 'typebox'],
    ['typebox', 'manual', 'valibot'],
    ['typebox', 'valibot', 'manual'],
    ['valibot', 'manual', 'typebox'],
    ['valibot', 'typebox', 'manual'],
  ];

  function validateValid(variant: VariantName) {
    for (const form of forms) {
      const validate = boundaries[variant][form];
      if (!validate) throw new Error(`missing ${variant}/${form}`);
      const result = validate(validInputs[form]);
      if (!result.value) throw new Error(`${variant}/${scale}/${form} valid measurement input rejected`);
      measurementSink = result.value;
    }
  }

  function validateInvalid(variant: VariantName) {
    for (const test of cases) {
      const validate = boundaries[variant][test.form];
      if (!validate) throw new Error(`missing ${variant}/${test.form}`);
      const result = validate(test.input);
      if (result.errors.length === 0) throw new Error(`${variant}/${scale}/${test.id} invalid measurement input accepted`);
      measurementSink = result.errors;
    }
  }

  function measureOperation(kind: 'valid' | 'invalid') {
    const operation = kind === 'valid' ? validateValid : validateInvalid;
    for (let index = 0; index < warmupIterations; index += 1) {
      for (const variant of rotations[index % rotations.length]!) {
        operation(variant);
      }
    }
    const samples: Record<VariantName, number[]> = { manual: [], typebox: [], valibot: [] };
    const executionOrder: string[] = [];
    for (let block = 0; block < blockCount; block += 1) {
      const order = rotations[block % rotations.length]!;
      executionOrder.push(order.join('-'));
      for (const variant of order) {
        samples[variant].push(measureBlock(() => operation(variant), iterationsPerBlock));
      }
    }
    const summarized = Object.fromEntries(variants.map((variant) => [variant, summarize(samples[variant], iterationsPerBlock, blockCount, warmupIterations)])) as Record<VariantName, RuntimeSummary>;
    return {
      executionOrder,
      variants: summarized,
      ratioToManual: Object.fromEntries(variants.map((variant) => [variant, summarized[variant].medianUs / summarized.manual.medianUs])),
      deltaToManualUs: Object.fromEntries(variants.map((variant) => [variant, summarized[variant].medianUs - summarized.manual.medianUs])),
    };
  }

  const valid = measureOperation('valid');
  const invalid = measureOperation('invalid');
  if (measurementSink === null) {
    throw new Error(`${scale} measurement sink was not updated`);
  }
  return {
    valid,
    invalid,
    invalidCasesPerIteration: cases.length,
    formsPerIteration: forms.length,
  };
}

function measureTypechecksInterleaved(tasks: { id: string; entry: string }[], repetitions: number) {
  for (const task of tasks) {
    execFileSync('bun', ['check', '--no-script', task.entry], { cwd: root, stdio: 'pipe' });
  }
  const samples = new Map<string, number[]>(tasks.map((task) => [task.id, []]));
  for (let repetition = 0; repetition < repetitions; repetition += 1) {
    for (const task of tasks) {
      const started = performance.now();
      execFileSync('bun', ['check', '--no-script', task.entry], { cwd: root, stdio: 'pipe' });
      samples.get(task.id)!.push(performance.now() - started);
    }
  }
  return new Map(tasks.map((task) => {
    const samplesMs = samples.get(task.id)!;
    return [task.id, { samplesMs, medianMs: median(samplesMs) }];
  }));
}

function measureModuleLoadsInterleaved(tasks: { id: string; variant: VariantName; scale: ValidationScaleName }[], repetitions: number) {
  const results = new Map<string, {
    variantSamplesMs: number[];
    bareSamplesMs: number[];
    pairedDeltasMs: number[];
    executionOrder: string[];
  }>(tasks.map((task) => [task.id, {
    variantSamplesMs: [],
    bareSamplesMs: [],
    pairedDeltasMs: [],
    executionOrder: [],
  }]));

  function measurePair(task: { id: string; variant: VariantName; scale: ValidationScaleName }, variantFirst: boolean, record: boolean) {
    const measurements: Record<'variant' | 'bare', number> = { variant: 0, bare: 0 };
    for (const kind of variantFirst ? ['variant', 'bare'] as const : ['bare', 'variant'] as const) {
      const args = kind === 'variant'
        ? ['src/validation-scaling/module-load.ts', task.variant, task.scale]
        : ['src/validation-scaling/module-load.ts', 'none', task.scale];
      const started = performance.now();
      execFileSync('bun', args, { cwd: root, stdio: 'pipe' });
      measurements[kind] = performance.now() - started;
    }
    if (record) {
      const result = results.get(task.id)!;
      result.variantSamplesMs.push(measurements.variant);
      result.bareSamplesMs.push(measurements.bare);
      result.pairedDeltasMs.push(measurements.variant - measurements.bare);
      result.executionOrder.push(variantFirst ? 'variant-first' : 'bare-first');
    }
  }

  for (const [index, task] of tasks.entries()) {
    measurePair(task, index % 2 === 0, false);
  }
  for (let repetition = 0; repetition < repetitions; repetition += 1) {
    for (const [index, task] of tasks.entries()) {
      measurePair(task, (repetition + index) % 2 === 0, true);
    }
  }

  return new Map(tasks.map((task) => {
    const result = results.get(task.id)!;
    return [task.id, {
      ...result,
      variantMedianMs: median(result.variantSamplesMs),
      bareMedianMs: median(result.bareSamplesMs),
      medianPairedDeltaMs: median(result.pairedDeltasMs),
    }];
  }));
}

const typecheckTasks = scales.flatMap((scale) => variants.map((variant) => ({
  id: `${scale}:${variant}`,
  entry: join(root, 'src/validation-scaling', variant, `${scale}.ts`),
})));
const typechecks = measureTypechecksInterleaved(typecheckTasks, ci ? 5 : 11);
const moduleLoadTasks = scales.flatMap((scale) => variants.map((variant) => ({
  id: `${scale}:${variant}`,
  variant,
  scale,
})));
const moduleLoads = measureModuleLoadsInterleaved(moduleLoadTasks, ci ? 8 : 16);

const cells = [];
for (const scale of scales) {
  const boundaries = {} as Record<VariantName, ValidationBoundary>;
  for (const variant of variants) {
    boundaries[variant] = await loadBoundary(variant, scale);
  }
  const runtime = measureRuntime(scale, boundaries);
  for (const variant of variants) {
    const boundary = boundaries[variant];
    const correctness = checkCorrectness(variant, scale, boundary);
    const files = surfaceFiles(variant, scale);
    const fileDetails = files.map((path) => ({ path, ...countLines(join(root, path)) }));
    const typecheck = typechecks.get(`${scale}:${variant}`);
    if (!typecheck) {
      throw new Error(`missing interleaved typecheck for ${scale}:${variant}`);
    }
    const moduleLoad = moduleLoads.get(`${scale}:${variant}`);
    if (!moduleLoad) {
      throw new Error(`missing interleaved module load for ${scale}:${variant}`);
    }
    cells.push({
      id: `${scale}:${variant}`,
      scale,
      variant,
      forms: scaleForms[scale],
      formCount: scaleForms[scale].length,
      surface: {
        files: fileDetails,
        fileCount: files.length,
        physicalLines: fileDetails.reduce((total, file) => total + file.physicalLines, 0),
        nonblankNonCommentLines: fileDetails.reduce((total, file) => total + file.nonblankNonCommentLines, 0),
        externalImports: externalImports[variant],
        dependencyPackageCount: externalImports[variant].length,
        dependencyBytes: dependencyBytes(externalImports[variant]),
      },
      correctness,
      feedback: {
        typecheck,
        moduleLoad,
      },
      runtime: {
        validExecutionOrder: runtime.valid.executionOrder,
        invalidExecutionOrder: runtime.invalid.executionOrder,
        formsPerIteration: runtime.formsPerIteration,
        invalidCasesPerIteration: runtime.invalidCasesPerIteration,
        valid: runtime.valid.variants[variant],
        invalid: runtime.invalid.variants[variant],
        validRatioToManual: runtime.valid.ratioToManual[variant],
        invalidRatioToManual: runtime.invalid.ratioToManual[variant],
        validDeltaToManualUs: runtime.valid.deltaToManualUs[variant],
        invalidDeltaToManualUs: runtime.invalid.deltaToManualUs[variant],
      },
    });
    console.log(`measured ${scale}:${variant}`);
  }
}

const artifact = {
  schema: 'validation-scaling-economics/v1',
  profile: ci ? 'ci' : 'full',
  bun: Bun.version,
  bunProcessVersion: process.version,
  platform: `${process.platform}/${process.arch}`,
  cpuCount: cpus().length,
  measuredAt: new Date().toISOString(),
  contract: {
    normalizedJsonInputs: true,
    acceptanceAndExactDiagnosticsOnly: true,
    outputIdentityMeasured: true,
    exactCorrectnessOutsideTimedLoops: true,
    scaleForms,
    invalidCaseCount: invalidCases.length,
  },
  variants,
  dependencyVersions: Object.fromEntries(['@sinclair/typebox', 'valibot'].map((name) => [name, packageManifest.dependencies[name]])),
  cells,
};
writeFileSync(artifactArgument, `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${artifactArgument}`);
