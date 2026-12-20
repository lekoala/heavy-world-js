import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ci = process.argv.includes('--ci');
const coldIterations = ci ? 5 : 11;
const warmIterations = ci ? 25 : 100;
const mutationIterations = ci ? 15 : 60;
const artifactPath = process.argv.includes('--artifact')
  ? process.argv[process.argv.indexOf('--artifact') + 1]
  : join(root, 'benchmarks/results/decision-workload-native.json');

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
    } else if (path.endsWith('.ts')) {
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
    measurementNote: 'production dependency closure inferred from declared package dependencies and installed package footprint; peer, optional and type-only capabilities are outside this closure; the footprint includes metadata, documentation and type artifacts, so it is not a dependency-owned application-code line count',
  };
}

function structuralInventory() {
  const directory = join(root, 'src/decision-workload/native');
  const files = walk(directory).sort();
  let totalLines = 0;
  let codeLines = 0;
  const internalImports = new Set();
  const externalImports = new Set();
  const externalTypeImports = new Set();
  const runtimeBuiltins = new Set();
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const lines = source.split(/\r?\n/);
    totalLines += lines.length;
    codeLines += lines.filter((line) => line.trim() && !line.trim().startsWith('//')).length;
    const importSpecifiers = [
      ...source.matchAll(/^import\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gm),
      ...source.matchAll(/^import\s+(?!type\b)['"]([^'"]+)['"]/gm),
      ...source.matchAll(/^export\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gm),
    ];
    for (const match of importSpecifiers) {
      const specifier = match[1];
      if (specifier.startsWith('.')) {
        internalImports.add(relative(directory, join(dirname(file), specifier)));
      } else if (specifier.startsWith('bun:')) {
        runtimeBuiltins.add(specifier);
      } else {
        externalImports.add(specifier);
      }
    }
    const typeSpecifiers = [
      ...source.matchAll(/^import\s+type\b[^;]*?from\s+['"]([^'"]+)['"]/gm),
      ...source.matchAll(/^export\s+type\b[^;]*?from\s+['"]([^'"]+)['"]/gm),
    ];
    for (const match of typeSpecifiers) {
      const specifier = match[1];
      if (!specifier.startsWith('.') && !specifier.startsWith('bun:')) {
        externalTypeImports.add(specifier);
      }
    }
  }
  return {
    inventoryMode: 'static application-owned source inventory; concept and request-trace inventories are declarative baseline metadata, not automatic framework tracing',
    implementationFiles: files.length,
    totalLines,
    codeLines,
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
    routeInventory: JSON.parse(readFileSync(join(root, 'experiments/decision-workload/workload-contract.json'), 'utf8')).routes.length,
    concepts: {
      inventoryMode: 'declarative baseline metadata; not automatic framework tracing',
      explicit: conceptInventory(),
      hiddenFramework: [],
      hiddenFrameworkNote: 'empty for the native baseline because no framework supplies application behavior by convention; future variants must declare rather than omit such concepts',
    },
    requestTraceability: traceabilityInventory(),
  };
}

function conceptInventory() {
  return [
    { concept: 'HTTP server lifecycle', implementation: 'Bun.serve fetch handler' },
    { concept: 'route dispatch', implementation: 'manual pathname and regex branches' },
    { concept: 'session authentication', implementation: 'in-memory session ids plus HttpOnly cookie' },
    { concept: 'credential verification', implementation: 'Bun.password Argon2id hashes' },
    { concept: 'mutation protection', implementation: 'per-session CSRF token' },
    { concept: 'input validation', implementation: 'manual field and item validation' },
    { concept: 'authorization', implementation: 'explicit owner/admin checks' },
    { concept: 'persistence', implementation: 'SQL schema and parameterized statements through bun:sqlite' },
    { concept: 'transaction boundary', implementation: 'bun:sqlite transaction callback' },
    { concept: 'HTML rendering', implementation: 'template literals with explicit escaping' },
    { concept: 'JSON representation', implementation: 'explicit serialized order objects' },
  ];
}

function traceabilityInventory() {
  const traces = {
    createOrder: ['app.ts', 'validation.ts', 'store.ts', 'types.ts'],
    listOrdersHtml: ['app.ts', 'store.ts', 'views.ts', 'types.ts'],
    transitionOrder: ['app.ts', 'store.ts', 'types.ts'],
    exportOrdersJson: ['app.ts', 'store.ts', 'types.ts'],
  };
  return Object.fromEntries(Object.entries(traces).map(([operation, files]) => [operation, {
    files,
    fileCount: files.length,
  }]));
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
  const child = spawn('bun', ['src/decision-workload/native/server.ts'], {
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

async function login(baseUrl, username, password) {
  const loginResponse = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({ username, password }),
  });
  if (loginResponse.status !== 303) {
    throw new Error(`login failed with ${loginResponse.status}`);
  }
  const cookie = (loginResponse.headers.get('set-cookie') ?? '').split(';')[0];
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
    const client = await login(server.baseUrl, 'agent', 'agent-password');
    loginSamples.push(now() - loginStarted);
    const ordersStarted = now();
    const response = await fetch(`${server.baseUrl}/orders`, { headers: headers(client) });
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
    const measuredBatches = ci ? 3 : 7;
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
    measurementNote: 'single-process local loopback measurements; each read/export dataset starts from an independent identical seeded copy, explicit warmups precede samples, and these are comparative rather than deployed-system capacity evidence',
  };
}

async function main() {
  const tempRoot = mkdtempSync(join(tmpdir(), 'decision-workload-probe-'));
  try {
    const structure = structuralInventory();
    const cold = await measureColdStart(tempRoot);
    const warm = await measureWarm(tempRoot);
    const artifact = {
      schemaVersion: 2,
      artifact: 'decision-workload-native',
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
        key: 'native',
        description: 'Bun.serve, bun:sqlite, manual routing, validation, sessions, CSRF and HTML escaping',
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
