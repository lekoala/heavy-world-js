import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ci = process.argv.includes('--ci');
const coldIterations = ci ? 7 : 31;
const warmIterations = ci ? 25 : 100;
const mutationIterations = ci ? 15 : 60;
const sharedConcepts = [
  { concept: 'HTTP server lifecycle', implementation: 'Bun.serve fetch handler' },
  { concept: 'session authentication', implementation: 'shared in-memory session ids plus HttpOnly cookie' },
  { concept: 'credential verification', implementation: 'Bun.password Argon2id hashes' },
  { concept: 'mutation protection', implementation: 'per-session CSRF token' },
  { concept: 'authorization', implementation: 'explicit owner/admin checks' },
  { concept: 'persistence', implementation: 'shared SQL schema and parameterized statements through bun:sqlite' },
  { concept: 'transaction boundary', implementation: 'shared bun:sqlite transaction callback' },
  { concept: 'HTML rendering', implementation: 'shared template literals with explicit escaping' },
  { concept: 'JSON representation', implementation: 'explicit serialized order objects' },
];

const variantDefinitions = {
  native: {
    serverArgs: ['src/decision-workload/native/server.ts'],
    directory: 'src/decision-workload/native',
    description: 'Bun.serve, manual routing and manual validation over the shared application modules',
    concepts: [
      { concept: 'route dispatch', implementation: 'manual pathname and regex branches' },
      { concept: 'input validation', implementation: 'manual field and item validation' },
    ],
    hiddenFramework: [],
    hiddenFrameworkNote: 'empty for the native baseline because no framework supplies application behavior by convention',
    boundaryFiles: {
      composition: ['src/decision-workload/native/app.ts'],
      validation: ['src/decision-workload/native/validation.ts'],
      rendering: ['src/decision-workload/shared/views.ts'],
      persistence: ['src/decision-workload/shared/store.ts'],
    },
    traces: {
      createOrder: ['native/app.ts', 'native/validation.ts', 'shared/order-candidate.ts', 'shared/order-form.ts', 'shared/store.ts', 'shared/types.ts'],
      listOrdersHtml: ['native/app.ts', 'shared/store.ts', 'shared/views.ts', 'shared/types.ts'],
      transitionOrder: ['native/app.ts', 'shared/store.ts', 'shared/types.ts'],
      exportOrdersJson: ['native/app.ts', 'shared/store.ts', 'shared/types.ts'],
    },
  },
  hono: {
    serverArgs: ['src/decision-workload/hono/server.ts'],
    directory: 'src/decision-workload/hono',
    description: 'Bun.serve, Hono routing/middleware composition and Valibot Standard Schema validation over the shared application modules',
    concepts: [
      { concept: 'route dispatch', implementation: 'Hono route declarations, parameters and middleware composition' },
      { concept: 'input validation', implementation: 'a Valibot schema invoked through the Standard Schema interface from application-controlled parsing, with canonical diagnostic adaptation because the contract mixes JSON and form representations' },
    ],
    hiddenFramework: [
      { concept: 'route/context dispatch', implementation: 'Hono matches parameterized routes and constructs the context object' },
    ],
    hiddenFrameworkNote: 'Hono supplies routing/context mechanics; body parsing and validation error representation remain application-controlled in this contract',
    boundaryFiles: {
      composition: ['src/decision-workload/hono/app.ts'],
      validation: ['src/decision-workload/hono/validation.ts'],
      rendering: ['src/decision-workload/shared/views.ts'],
      persistence: ['src/decision-workload/shared/store.ts'],
    },
    traces: {
      createOrder: ['hono/app.ts', 'hono/validation.ts', 'shared/order-candidate.ts', 'shared/order-form.ts', 'shared/store.ts', 'shared/types.ts'],
      listOrdersHtml: ['hono/app.ts', 'shared/store.ts', 'shared/views.ts', 'shared/types.ts'],
      transitionOrder: ['hono/app.ts', 'shared/store.ts', 'shared/types.ts'],
      exportOrdersJson: ['hono/app.ts', 'shared/store.ts', 'shared/types.ts'],
    },
  },
  elysia: {
    serverArgs: ['src/decision-workload/elysia/server.ts'],
    directory: 'src/decision-workload/elysia',
    description: 'Bun.serve, Elysia route/lifecycle composition and integrated TypeBox validation over the shared application modules',
    concepts: [
      { concept: 'route dispatch', implementation: 'Elysia route declarations, lifecycle hooks and context composition' },
      { concept: 'input validation', implementation: 'integrated TypeBox body schema, with application transform and validation-error glue for mixed form/JSON adaptation, numeric-string normalization and canonical diagnostics' },
    ],
    hiddenFramework: [
      { concept: 'body parsing', implementation: 'Elysia parses JSON and urlencoded form bodies before route code' },
      { concept: 'schema validation lifecycle', implementation: 'Elysia applies TypeBox body schemas and produces validation errors before the handler' },
      { concept: 'route/context dispatch', implementation: 'Elysia matches parameterized routes, injects derived context properties and constructs the context object' },
    ],
    hiddenFrameworkNote: 'these are framework-supplied mechanics made explicit for comparison; they are not automatically counted as application-owned lines',
    boundaryFiles: {
      composition: ['src/decision-workload/elysia/app.ts'],
      validation: ['src/decision-workload/elysia/validation.ts'],
      rendering: ['src/decision-workload/shared/views.ts'],
      persistence: ['src/decision-workload/shared/store.ts'],
    },
    traces: {
      createOrder: ['elysia/app.ts', 'elysia/validation.ts', 'shared/order-candidate.ts', 'shared/order-form.ts', 'shared/store.ts', 'shared/types.ts'],
      listOrdersHtml: ['elysia/app.ts', 'shared/store.ts', 'shared/views.ts', 'shared/types.ts'],
      transitionOrder: ['elysia/app.ts', 'shared/store.ts', 'shared/types.ts'],
      exportOrdersJson: ['elysia/app.ts', 'shared/store.ts', 'shared/types.ts'],
    },
  },
  'itty-routing': {
    serverArgs: ['src/decision-workload/itty-routing/server.ts'],
    directory: 'src/decision-workload/itty-routing',
    description: 'Bun.serve with only routing replaced by itty-router; validation, rendering, persistence and business rules remain the native baseline choices',
    concepts: [
      { concept: 'route dispatch', implementation: 'itty-router route declarations and parameter extraction plus application-owned canonical path admission glue' },
      { concept: 'input validation', implementation: 'manual field and item validation copied from the native baseline' },
    ],
    hiddenFramework: [
      { concept: 'route/path normalization and parameter extraction', implementation: 'itty-router compiles route strings, accepts loose path spellings internally and populates request params/query objects' },
    ],
    hiddenFrameworkNote: 'the variant adds explicit canonical path admission because itty-router does not provide strict path matching; the CSRF mutation boundary remains application-owned',
    boundaryFiles: {
      composition: ['src/decision-workload/itty-routing/app.ts'],
      validation: ['src/decision-workload/itty-routing/validation.ts'],
      rendering: ['src/decision-workload/shared/views.ts'],
      persistence: ['src/decision-workload/shared/store.ts'],
    },
    traces: {
      createOrder: ['itty-routing/app.ts', 'itty-routing/validation.ts', 'shared/order-candidate.ts', 'shared/order-form.ts', 'shared/store.ts', 'shared/types.ts'],
      listOrdersHtml: ['itty-routing/app.ts', 'shared/store.ts', 'shared/views.ts', 'shared/types.ts'],
      transitionOrder: ['itty-routing/app.ts', 'shared/store.ts', 'shared/types.ts'],
      exportOrdersJson: ['itty-routing/app.ts', 'shared/store.ts', 'shared/types.ts'],
    },
  },
  'typebox-validation': {
    serverArgs: ['src/decision-workload/typebox-validation/server.ts'],
    directory: 'src/decision-workload/typebox-validation',
    description: 'Bun.serve with only manual validation replaced by a compiled TypeBox schema; routing, rendering, persistence and business rules remain the native baseline choices',
    concepts: [
      { concept: 'route dispatch', implementation: 'manual pathname and regex branches copied from the native baseline' },
      { concept: 'input validation', implementation: 'compiled TypeBox schema with application-owned numeric conversion and canonical diagnostic adaptation' },
    ],
    hiddenFramework: [],
    hiddenFrameworkNote: 'TypeBox validation is explicitly invoked in application code; it is a library dependency rather than a framework lifecycle in this isolated variant',
    boundaryFiles: {
      composition: ['src/decision-workload/typebox-validation/app.ts'],
      validation: ['src/decision-workload/typebox-validation/validation.ts'],
      rendering: ['src/decision-workload/shared/views.ts'],
      persistence: ['src/decision-workload/shared/store.ts'],
    },
    traces: {
      createOrder: ['typebox-validation/app.ts', 'typebox-validation/validation.ts', 'shared/order-candidate.ts', 'shared/order-form.ts', 'shared/store.ts', 'shared/types.ts'],
      listOrdersHtml: ['typebox-validation/app.ts', 'shared/store.ts', 'shared/views.ts', 'shared/types.ts'],
      transitionOrder: ['typebox-validation/app.ts', 'shared/store.ts', 'shared/types.ts'],
      exportOrdersJson: ['typebox-validation/app.ts', 'shared/store.ts', 'shared/types.ts'],
    },
  },
  'kita-rendering': {
    serverArgs: ['src/decision-workload/kita-rendering/server.ts'],
    directory: 'src/decision-workload/kita-rendering',
    description: 'Bun.serve with only template-literal rendering replaced by Kita HTML TSX components; routing, validation, persistence and business rules remain the native baseline choices',
    concepts: [
      { concept: 'route dispatch', implementation: 'manual pathname and regex branches copied from the native baseline' },
      { concept: 'input validation', implementation: 'manual field and item validation copied from the native baseline' },
      { concept: 'HTML rendering', implementation: 'Kita HTML TSX components with explicit safe leaves, explicit escapeHtml calls for mixed markup/text and a synchronous-rendering assertion' },
      { concept: 'rendering type integration', implementation: 'TSX compilation requires react-jsx and @kitajs/html as the JSX import source in tsconfig' },
    ],
    hiddenFramework: [
      { concept: 'JSX string composition', implementation: 'Kita turns component trees into HTML strings rather than DOM nodes' },
      { concept: 'contextual escaping discipline', implementation: 'Kita does not escape children by default; safe leaves and explicit escapeHtml calls determine the guarantee' },
    ],
    hiddenFrameworkNote: 'the rendering guarantee depends on correct local use of safe and escapeHtml; the repository does not add the separate Kita XSS scanner because that would change the pinned TypeScript toolchain used by earlier probes',
    boundaryFiles: {
      composition: ['src/decision-workload/kita-rendering/app.ts'],
      validation: ['src/decision-workload/kita-rendering/validation.ts'],
      rendering: ['src/decision-workload/kita-rendering/views.tsx'],
      persistence: ['src/decision-workload/shared/store.ts'],
    },
    traces: {
      createOrder: ['kita-rendering/app.ts', 'kita-rendering/validation.ts', 'shared/order-candidate.ts', 'shared/order-form.ts', 'shared/store.ts', 'shared/types.ts'],
      listOrdersHtml: ['kita-rendering/app.ts', 'shared/store.ts', 'kita-rendering/views.tsx', 'shared/types.ts'],
      transitionOrder: ['kita-rendering/app.ts', 'shared/store.ts', 'shared/types.ts'],
      exportOrdersJson: ['kita-rendering/app.ts', 'shared/store.ts', 'shared/types.ts'],
    },
  },
  'drizzle-persistence': {
    serverArgs: ['src/decision-workload/drizzle-persistence/server.ts'],
    directory: 'src/decision-workload/drizzle-persistence',
    description: 'Bun.serve with only the raw SQL store replaced by Drizzle ORM over bun:sqlite; routing, validation, rendering and business rules remain the native baseline choices',
    concepts: [
      { concept: 'route dispatch', implementation: 'manual pathname and regex branches copied from the native baseline' },
      { concept: 'input validation', implementation: 'manual field and item validation copied from the native baseline' },
      { concept: 'persistence', implementation: 'Drizzle table/query abstraction over the same SQLite schema, with raw DDL retained because runtime query building is the isolated dependency boundary' },
    ],
    hiddenFramework: [
      { concept: 'SQL generation', implementation: 'Drizzle composes parameterized SQL from table definitions and query-builder calls' },
      { concept: 'column/result mapping', implementation: 'Drizzle maps camelCase schema properties to snake_case columns and shaped result rows' },
      { concept: 'transaction callback lifecycle', implementation: 'Drizzle owns transaction begin/commit/rollback around the callback' },
    ],
    hiddenFrameworkNote: 'the same SQLite constraints remain the correctness backstop; Drizzle schema declarations do not replace the raw migration DDL or encode every database CHECK constraint',
    boundaryFiles: {
      composition: ['src/decision-workload/drizzle-persistence/app.ts'],
      validation: ['src/decision-workload/drizzle-persistence/validation.ts'],
      rendering: ['src/decision-workload/shared/views.ts'],
      persistence: ['src/decision-workload/drizzle-persistence/store.ts', 'src/decision-workload/drizzle-persistence/schema.ts'],
    },
    traces: {
      createOrder: ['drizzle-persistence/app.ts', 'drizzle-persistence/validation.ts', 'shared/order-candidate.ts', 'drizzle-persistence/store.ts', 'drizzle-persistence/schema.ts', 'shared/types.ts'],
      listOrdersHtml: ['drizzle-persistence/app.ts', 'drizzle-persistence/store.ts', 'drizzle-persistence/schema.ts', 'shared/views.ts', 'shared/types.ts'],
      transitionOrder: ['drizzle-persistence/app.ts', 'drizzle-persistence/store.ts', 'drizzle-persistence/schema.ts', 'shared/types.ts'],
      exportOrdersJson: ['drizzle-persistence/app.ts', 'drizzle-persistence/store.ts', 'drizzle-persistence/schema.ts', 'shared/types.ts'],
    },
  },
};

const variantArg = process.argv.find((argument) => argument.startsWith('--variant='));
const variantName = variantArg ? variantArg.slice('--variant='.length) : 'native';
const variant = variantDefinitions[variantName];
if (!variant) {
  throw new Error(`unknown decision workload variant: ${variantName}`);
}

const artifactArgument = process.argv.includes('--artifact')
  ? process.argv[process.argv.indexOf('--artifact') + 1]
  : join(root, `benchmarks/results/${ci ? 'ci-' : ''}decision-workload-${variantName}.json`);
if (!artifactArgument) {
  throw new Error('artifact path is required');
}
const artifactPath = artifactArgument;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function now() {
  return performance.now();
}

function walk(directory) {
  const entries = readdirSync(directory);
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      files.push(...walk(path));
    } else if (path.endsWith('.ts') || path.endsWith('.tsx')) {
      files.push(path);
    }
  }
  return files;
}

function packageName(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function directoryStats(directory) {
  let files = 0;
  let logicalBytes = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = directoryStats(path);
      files += nested.files;
      logicalBytes += nested.logicalBytes;
    } else if (entry.isFile()) {
      files += 1;
      logicalBytes += statSync(path).size;
    }
  }
  return { files, logicalBytes };
}

function dependencyInventory(externalImports) {
  const directPackages = [...new Set([...externalImports].map(packageName))].sort();
  const packages = new Map();
  const missingPackages = [];
  function visit(name) {
    if (packages.has(name) || missingPackages.includes(name)) {
      return;
    }
    const directory = join(root, 'node_modules', name);
    const packageJsonPath = join(directory, 'package.json');
    if (!existsSync(packageJsonPath)) {
      missingPackages.push(name);
      return;
    }
    const metadata = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
    const stats = directoryStats(directory);
    packages.set(name, {
      version: metadata.version ?? null,
      files: stats.files,
      logicalBytes: stats.logicalBytes,
    });
    for (const dependency of Object.keys(metadata.dependencies ?? {}).sort()) {
      visit(dependency);
    }
  }
  for (const name of directPackages) {
    visit(name);
  }
  const entries = [...packages.entries()].sort(([left], [right]) => left.localeCompare(right));
  return {
    directPackages,
    transitivePackageCount: entries.filter(([name]) => !directPackages.includes(name)).length,
    packageCount: entries.length,
    missingPackages: missingPackages.sort(),
    packages: Object.fromEntries(entries),
    totalFiles: entries.reduce((total, [, entry]) => total + entry.files, 0),
    totalLogicalBytes: entries.reduce((total, [, entry]) => total + entry.logicalBytes, 0),
    measurementNote: 'production dependency closure inferred from declared package dependencies and installed package footprint; peer and optional capabilities are outside this closure, while declared dependencies are included even when their payload is primarily type artifacts; the footprint includes metadata, documentation and type artifacts, so it is not a dependency-owned application-code line count',
  };
}

function importSpecifiers(source) {
  return [
    ...source.matchAll(/^import\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gms),
    ...source.matchAll(/^import\s+(?!type\b)['"]([^'"]+)['"]/gms),
    ...source.matchAll(/^export\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gms),
    ...source.matchAll(/^import\s+type\b[^;]*?from\s+['"]([^'"]+)['"]/gms),
    ...source.matchAll(/^export\s+type\b[^;]*?from\s+['"]([^'"]+)['"]/gms),
  ].map((match) => match[1]);
}

function runtimeImportSpecifiers(source) {
  return [
    ...source.matchAll(/^import\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gms),
    ...source.matchAll(/^import\s+(?!type\b)['"]([^'"]+)['"]/gms),
    ...source.matchAll(/^export\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gms),
  ].map((match) => match[1]);
}

function resolveRelativeImport(file, specifier) {
  const target = join(dirname(file), specifier);
  if (target.endsWith('.ts') || target.endsWith('.tsx')) {
    return target;
  }
  for (const extension of ['.ts', '.tsx']) {
    if (existsSync(`${target}${extension}`)) {
      return `${target}${extension}`;
    }
  }
  return `${target}.ts`;
}

function implementationFiles(directory) {
  const pending = walk(directory).sort();
  const files = new Set(pending);
  for (let index = 0; index < pending.length; index += 1) {
    const file = pending[index];
    const source = readFileSync(file, 'utf8');
    for (const specifier of importSpecifiers(source)) {
      if (!specifier.startsWith('.')) {
        continue;
      }
      const target = resolveRelativeImport(file, specifier);
      if (existsSync(target) && !files.has(target)) {
        files.add(target);
        pending.push(target);
      }
    }
  }
  return [...files].sort();
}

function traceabilityInventory() {
  return Object.fromEntries(Object.entries(variant.traces).map(([operation, files]) => [operation, {
    files,
    fileCount: files.length,
  }]));
}

function boundaryOwnership(fileStats) {
  const boundaries = {};
  const assignedFiles = new Set();
  const missingFiles = [];
  for (const boundary of ['composition', 'validation', 'rendering', 'persistence']) {
    const files = variant.boundaryFiles[boundary] ?? [];
    const stats = { files, fileCount: 0, totalLines: 0, codeLines: 0 };
    for (const file of files) {
      const fileStat = fileStats.get(file);
      if (!fileStat) {
        missingFiles.push(file);
        continue;
      }
      assignedFiles.add(file);
      stats.fileCount += 1;
      stats.totalLines += fileStat.totalLines;
      stats.codeLines += fileStat.codeLines;
    }
    boundaries[boundary] = stats;
  }
  const supportFiles = [];
  let supportTotalLines = 0;
  let supportCodeLines = 0;
  for (const [file, stat] of [...fileStats.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    if (assignedFiles.has(file)) {
      continue;
    }
    supportFiles.push(file);
    supportTotalLines += stat.totalLines;
    supportCodeLines += stat.codeLines;
  }
  boundaries.support = {
    files: supportFiles,
    fileCount: supportFiles.length,
    totalLines: supportTotalLines,
    codeLines: supportCodeLines,
  };
  return {
    measurementNote: 'declarative semantic ownership by dependency boundary; support files are common application infrastructure and entrypoint code not being substituted in D2, while D1 framework variants keep the same baseline rendering/persistence files',
    missingFiles: missingFiles.sort(),
    boundaries,
  };
}

function structuralInventory() {
  const directory = join(root, variant.directory);
  const sharedDirectory = join(root, 'src/decision-workload/shared');
  const files = implementationFiles(directory);
  let totalLines = 0;
  let codeLines = 0;
  let sharedFiles = 0;
  let sharedTotalLines = 0;
  let sharedCodeLines = 0;
  let variantFiles = 0;
  let variantTotalLines = 0;
  let variantCodeLines = 0;
  const internalImports = new Set();
  const externalImports = new Set();
  const externalTypeImports = new Set();
  const runtimeBuiltins = new Set();
  const fileStats = new Map();
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const lines = source.split(/\r?\n/);
    if (lines.at(-1) === '') {
      lines.pop();
    }
    const fileTotalLines = lines.length;
    const fileCodeLines = lines.filter((line) => line.trim() && !line.trim().startsWith('//')).length;
    totalLines += fileTotalLines;
    codeLines += fileCodeLines;
    fileStats.set(relative(root, file), { totalLines: fileTotalLines, codeLines: fileCodeLines });
    if (file.startsWith(sharedDirectory)) {
      sharedFiles += 1;
      sharedTotalLines += fileTotalLines;
      sharedCodeLines += fileCodeLines;
    } else {
      variantFiles += 1;
      variantTotalLines += fileTotalLines;
      variantCodeLines += fileCodeLines;
    }
    for (const specifier of runtimeImportSpecifiers(source)) {
      if (specifier.startsWith('.')) {
        internalImports.add(relative(root, resolveRelativeImport(file, specifier)));
      } else if (specifier.startsWith('bun:')) {
        runtimeBuiltins.add(specifier);
      } else {
        externalImports.add(specifier);
      }
    }
    const typeSpecifiers = [
      ...source.matchAll(/^import\s+type\b[^;]*?from\s+['"]([^'"]+)['"]/gms),
      ...source.matchAll(/^export\s+type\b[^;]*?from\s+['"]([^'"]+)['"]/gms),
    ];
    for (const match of typeSpecifiers) {
      const specifier = match[1];
      if (!specifier.startsWith('.') && !specifier.startsWith('bun:')) {
        externalTypeImports.add(specifier);
      }
    }
  }
  return {
    inventoryMode: 'static application-owned source inventory closed over local relative imports; concept and request-trace inventories are declarative variant metadata, not automatic framework tracing',
    implementationFiles: files.length,
    implementationFileList: files.map((file) => relative(root, file)),
    totalLines,
    codeLines,
    composition: {
      sharedFiles,
      sharedTotalLines,
      sharedCodeLines,
      variantFiles,
      variantTotalLines,
      variantCodeLines,
      measurementNote: 'shared lines are common application-owned infrastructure reused by the variant; variant lines are files physically present in the variant directory, including unchanged control copies in D2, so boundary ownership—not raw marginal variant totals—is the measure of isolated dependency cost',
    },
    codeOwnership: {
      applicationOwnedFiles: files.length,
      applicationOwnedTotalLines: totalLines,
      applicationOwnedCodeLines: codeLines,
      dependencyOwnedRuntimeImportCount: externalImports.size,
      dependencyOwnedCodeLines: externalImports.size === 0 ? 0 : null,
      measurementNote: 'application-owned line counts do not include code moved into dependencies; zero is meaningful only when there are no external runtime imports, while null means not yet measured',
    },
    internalImportCount: internalImports.size,
    runtimeBuiltins: [...runtimeBuiltins].sort(),
    externalRuntimeDependencies: [...externalImports].sort(),
    externalTypeDependencies: [...externalTypeImports].sort(),
    dependencyFootprint: dependencyInventory(externalImports),
    boundaryOwnership: boundaryOwnership(fileStats),
    routeInventory: JSON.parse(readFileSync(join(root, 'experiments/decision-workload/workload-contract.json'), 'utf8')).routes.length,
    concepts: {
      inventoryMode: 'declarative variant metadata; not automatic framework tracing',
      explicit: [...new Map([...sharedConcepts, ...variant.concepts].map((entry) => [entry.concept, entry])).values()],
      hiddenFramework: variant.hiddenFramework,
      hiddenFrameworkNote: variant.hiddenFrameworkNote,
    },
    requestTraceability: traceabilityInventory(),
  };
}

async function waitForServer(child) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`server timeout: ${output}`)), 10000);
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const line = output.split(/\r?\n/).find((entry) => entry.includes('"ready":true'));
      if (line) {
        clearTimeout(timer);
        resolve(JSON.parse(line));
      }
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited with ${code}: ${output}`));
    });
  });
}

async function startServer(dbPath) {
  const child = spawn('bun', variant.serverArgs, {
    cwd: root,
    env: { ...process.env, DECISION_WORKLOAD_PORT: '0', DECISION_WORKLOAD_DB: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const ready = await waitForServer(child);
  return { child, baseUrl: `http://127.0.0.1:${ready.port}` };
}

async function stopServer(server) {
  if (!server.child.killed) {
    server.child.kill('SIGTERM');
  }
  await new Promise((resolve) => server.child.once('exit', resolve));
}

function rssMiB(pid) {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = /^VmRSS:\s+(\d+) kB/m.exec(status);
    return match ? Number(match[1]) / 1024 : null;
  } catch {
    return null;
  }
}

async function loginOnly(baseUrl, username, password) {
  const loginResponse = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({ username, password }),
  });
  if (loginResponse.status !== 303) {
    throw new Error(`login failed with ${loginResponse.status}`);
  }
  return (loginResponse.headers.get('set-cookie') ?? '').split(';')[0];
}

async function login(baseUrl, username, password) {
  const cookie = await loginOnly(baseUrl, username, password);
  const form = await fetch(`${baseUrl}/orders/new`, { headers: { cookie } });
  const html = await form.text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1];
  if (!csrf) {
    throw new Error('missing csrf token');
  }
  return { cookie, csrf };
}

function headers(client, extra = {}) {
  return { cookie: client.cookie, 'x-csrf-token': client.csrf, ...extra };
}

async function measureOperation(iterations, operation) {
  const samples = [];
  for (let index = 0; index < iterations; index += 1) {
    const started = now();
    await operation(index);
    samples.push(now() - started);
  }
  return {
    iterations,
    medianMs: median(samples),
    minMs: Math.min(...samples),
    maxMs: Math.max(...samples),
    samplesMs: samples,
  };
}

function provisionDatabase(dbPath, orderCount = 0) {
  execFileSync('bun', ['scripts/provision-decision-workload-db.ts', dbPath, String(orderCount)], { cwd: root, stdio: 'pipe' });
}

function provisionDatasetCopy(tempRoot, label, orderCount) {
  const sourcePath = join(tempRoot, `dataset-${label}-source.sqlite`);
  const copyPath = join(tempRoot, `dataset-${label}-${crypto.randomUUID()}.sqlite`);
  if (!existsSync(sourcePath)) {
    provisionDatabase(sourcePath, orderCount);
  }
  copyFileSync(sourcePath, copyPath);
  return copyPath;
}

function bunVersion() {
  return execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim();
}

async function measureColdStart(tempRoot) {
  const startupSamples = [];
  const loginSamples = [];
  const ordersSamples = [];
  const firstCorrectFeedbackSamples = [];
  for (let index = 0; index < coldIterations; index += 1) {
    const dbPath = join(tempRoot, `cold-${index}.sqlite`);
    provisionDatabase(dbPath);
    const started = now();
    const server = await startServer(dbPath);
    await fetch(`${server.baseUrl}/health`).then((response) => response.json());
    startupSamples.push(now() - started);
    const feedbackStarted = now();
    const loginStarted = now();
    const cookie = await loginOnly(server.baseUrl, 'agent', 'agent-password');
    loginSamples.push(now() - loginStarted);
    const ordersStarted = now();
    const response = await fetch(`${server.baseUrl}/orders`, { headers: { cookie } });
    const html = await response.text();
    if (response.status !== 200 || !html.includes('<h1>Orders</h1>')) {
      throw new Error('first business feedback did not render the order list');
    }
    ordersSamples.push(now() - ordersStarted);
    firstCorrectFeedbackSamples.push(now() - feedbackStarted);
    await stopServer(server);
  }
  return {
    iterations: coldIterations,
    processStartToHealthMedianMs: median(startupSamples),
    loginMedianMs: median(loginSamples),
    firstOrdersHtmlAfterLoginMedianMs: median(ordersSamples),
    loginToFirstOrdersHtmlMedianMs: median(firstCorrectFeedbackSamples),
    startupSamplesMs: startupSamples,
    loginSamplesMs: loginSamples,
    firstOrdersHtmlAfterLoginSamplesMs: ordersSamples,
    firstCorrectFeedbackSamplesMs: firstCorrectFeedbackSamples,
  };
}

function datasetDefinitions() {
  return ci
    ? { small: 3, standard: 20, large: 80 }
    : { small: 5, standard: 50, large: 200 };
}

async function measureOperationWithWarmup(iterations, warmupIterations, operation) {
  for (let index = 0; index < warmupIterations; index += 1) {
    await operation(index);
  }
  const measured = await measureOperation(iterations, operation);
  return { warmupIterations, ...measured };
}

function summarizeRounds(rounds, warmupIterations) {
  const roundMedians = rounds.map((round) => round.medianMs);
  return {
    warmupIterations,
    iterationsPerRound: rounds[0]?.iterations ?? 0,
    rounds: rounds.length,
    roundMediansMs: roundMedians,
    medianMs: median(roundMedians),
    minRoundMedianMs: Math.min(...roundMedians),
    maxRoundMedianMs: Math.max(...roundMedians),
  };
}

async function measureReadRepresentation(tempRoot, datasets) {
  const warmupIterations = ci ? 3 : 10;
  const rounds = 3;
  const labels = Object.keys(datasets);
  const collected = Object.fromEntries(labels.map((label) => [label, { readHtml: [], exportJson: [] }]));
  for (let round = 0; round < rounds; round += 1) {
    const roundLabels = [...labels.slice(round % labels.length), ...labels.slice(0, round % labels.length)];
    for (const label of roundLabels) {
      const server = await startServer(provisionDatasetCopy(tempRoot, label, datasets[label]));
      try {
        const agent = await login(server.baseUrl, 'agent', 'agent-password');
        async function measureReadHtml() {
          return measureOperationWithWarmup(warmIterations, warmupIterations, async () => {
            const response = await fetch(`${server.baseUrl}/orders`, { headers: headers(agent) });
            const body = await response.text();
            if (response.status !== 200 || !body.includes('<h1>Orders</h1>')) {
              throw new Error(`unexpected order list response ${response.status}`);
            }
          });
        }
        async function measureExportJson() {
          return measureOperationWithWarmup(warmIterations, warmupIterations, async () => {
            const response = await fetch(`${server.baseUrl}/orders/export.json`, { headers: headers(agent) });
            const body = await response.json();
            if (response.status !== 200 || !Array.isArray(body.orders)) {
              throw new Error(`unexpected export response ${response.status}`);
            }
          });
        }
        let readHtml;
        let exportJson;
        if (round % 2 === 0) {
          readHtml = await measureReadHtml();
          exportJson = await measureExportJson();
        } else {
          exportJson = await measureExportJson();
          readHtml = await measureReadHtml();
        }
        collected[label].readHtml.push(readHtml);
        collected[label].exportJson.push(exportJson);
      } finally {
        await stopServer(server);
      }
    }
  }
  return Object.fromEntries(labels.map((label) => [label, {
    seededAgentOrders: datasets[label],
    readHtml: summarizeRounds(collected[label].readHtml, warmupIterations),
    exportJson: summarizeRounds(collected[label].exportJson, warmupIterations),
  }]));
}

async function createOrderRequest(server, agent, sequence) {
  const reference = `ORD-${sequence}`;
  const response = await fetch(`${server.baseUrl}/orders`, {
    method: 'POST',
    redirect: 'manual',
    headers: headers(agent, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      reference,
      customerName: `Customer ${sequence}`,
      customerEmail: `customer${sequence}@example.com`,
      items: [{ sku: 'SKU-000001', quantity: 2, unitPriceCents: 1299 }],
    }),
  });
  if (response.status !== 201) {
    throw new Error(`order creation failed with ${response.status}: ${await response.text()}`);
  }
  await response.json();
}

async function measureTransactionalCreate(tempRoot, standardOrders) {
  const warmupIterations = ci ? 3 : 10;
  const server = await startServer(provisionDatasetCopy(tempRoot, 'standard', standardOrders));
  try {
    const agent = await login(server.baseUrl, 'agent', 'agent-password');
    for (let index = 0; index < warmupIterations; index += 1) {
      const exportRound = index % 2 === 1;
      const response = await fetch(`${server.baseUrl}${exportRound ? '/orders/export.json' : '/orders'}`, { headers: headers(agent) });
      if (exportRound) {
        const body = await response.json();
        if (response.status !== 200 || !Array.isArray(body.orders)) {
          throw new Error(`unexpected warmup export response ${response.status}`);
        }
      } else {
        const body = await response.text();
        if (response.status !== 200 || !body.includes('<h1>Orders</h1>')) {
          throw new Error(`unexpected warmup HTML response ${response.status}`);
        }
      }
    }
    let sequence = 800000;
    const measured = await measureOperation(mutationIterations, async () => {
      sequence += 1;
      await createOrderRequest(server, agent, sequence);
    });
    return {
      dataset: 'standard-copy',
      initiallySeededAgentOrders: standardOrders,
      growthNote: 'each creation intentionally persists; samples therefore include the incremental growth of a small standard dataset, while read/export measurements use independent unmodified copies',
      warmupIterations,
      warmupNote: 'the measured process is warmed with non-mutating reads on its initial standard dataset; creation requests are not prewarmed because every successful creation mutates that dataset',
      ...measured,
    };
  } finally {
    await stopServer(server);
  }
}

async function measureConcurrentRead(tempRoot, standardOrders) {
  const server = await startServer(provisionDatasetCopy(tempRoot, 'standard', standardOrders));
  try {
    const agent = await login(server.baseUrl, 'agent', 'agent-password');
    const concurrency = 10;
    const perWorker = ci ? 5 : 20;
    async function batch() {
      const started = now();
      await Promise.all(Array.from({ length: concurrency }, async () => {
        for (let index = 0; index < perWorker; index += 1) {
          const response = await fetch(`${server.baseUrl}/orders`, { headers: headers(agent) });
          await response.text();
          if (response.status !== 200) {
            throw new Error(`concurrent read failed with ${response.status}`);
          }
        }
      }));
      return now() - started;
    }
    await batch();
    const measuredBatches = ci ? 3 : 11;
    const batchTotalsMs = [];
    for (let index = 0; index < measuredBatches; index += 1) {
      batchTotalsMs.push(await batch());
    }
    const medianTotalMs = median(batchTotalsMs);
    const requestsPerBatch = concurrency * perWorker;
    return {
      dataset: 'standard-copy',
      initiallySeededAgentOrders: standardOrders,
      concurrency,
      requestsPerBatch,
      totalRequests: requestsPerBatch,
      measuredBatches,
      warmupBatch: true,
      batchTotalsMs,
      totalMs: medianTotalMs,
      throughputRequestsPerSecond: (requestsPerBatch * 1000) / medianTotalMs,
      residentSetAfterWarmupMiB: rssMiB(server.child.pid),
    };
  } finally {
    await stopServer(server);
  }
}

async function measureWarm(tempRoot) {
  const datasets = datasetDefinitions();
  const representation = await measureReadRepresentation(tempRoot, datasets);
  const transactionalCreate = await measureTransactionalCreate(tempRoot, datasets.standard);
  const concurrentRead = await measureConcurrentRead(tempRoot, datasets.standard);
  return {
    datasets: Object.fromEntries(Object.entries(datasets).map(([label, orderCount]) => [label, { seededAgentOrders: orderCount }])),
    representation,
    representationProtocol: 'three rotated rounds; dataset order rotates each round and HTML/JSON measurement order alternates each round',
    transactionalCreate,
    concurrentRead,
    residentSetAfterWarmupMiB: concurrentRead.residentSetAfterWarmupMiB,
    measurementNote: 'single-process local loopback measurements; each read/export dataset starts from an independent identical seeded copy, explicit warmups precede samples; variants are measured in separate sequential probe executions rather than interleaved rounds, so small warm timing differences are not a framework ranking and these are comparative rather than deployed-system capacity evidence',
  };
}

async function main() {
  const tempRoot = mkdtempSync(join(tmpdir(), 'decision-workload-probe-'));
  try {
    const structure = structuralInventory();
    const cold = await measureColdStart(tempRoot);
    const warm = await measureWarm(tempRoot);
    const artifact = {
      schemaVersion: 3,
      artifact: `decision-workload-${variantName}`,
      generatedAt: new Date().toISOString(),
      profile: ci ? 'ci' : 'full',
      runtime: {
        bunVersion: bunVersion(),
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        logicalCpus: cpus().length,
      },
      variant: {
        key: variantName,
        description: variant.description,
      },
      structure,
      cold,
      warm,
    };
    writeFileSync(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`);
    console.log(`wrote ${artifactPath}`);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

await main();
