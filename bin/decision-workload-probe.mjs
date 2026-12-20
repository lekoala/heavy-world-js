import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
  return sorted[Math.floor(sorted.length / 2)];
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

function structuralInventory() {
  const directory = join(root, 'src/decision-workload/native');
  const files = walk(directory).sort();
  let totalLines = 0;
  let codeLines = 0;
  const internalImports = new Set();
  const externalImports = new Set();
  const runtimeBuiltins = new Set();
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const lines = source.split(/\r?\n/);
    totalLines += lines.length;
    codeLines += lines.filter((line) => line.trim() && !line.trim().startsWith('//')).length;
    for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      const specifier = match[1];
      if (specifier.startsWith('.')) {
        internalImports.add(relative(directory, join(dirname(file), specifier)));
      } else if (specifier.startsWith('bun:')) {
        runtimeBuiltins.add(specifier);
      } else {
        externalImports.add(specifier);
      }
    }
  }
  return {
    implementationFiles: files.length,
    totalLines,
    codeLines,
    internalImportCount: internalImports.size,
    runtimeBuiltins: [...runtimeBuiltins].sort(),
    externalRuntimeDependencies: [...externalImports].sort(),
    routeInventory: JSON.parse(readFileSync(join(root, 'experiments/decision-workload/workload-contract.json'), 'utf8')).routes.length,
    concepts: conceptInventory(),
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
    child.once('exit', (code) => reject(new Error(`server exited with ${code}: ${output}`)));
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

function provisionDatabase(dbPath) {
  execFileSync('bun', ['scripts/provision-decision-workload-db.ts', dbPath], { cwd: root, stdio: 'pipe' });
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

async function measureWarm(server, tempRoot) {
  const agent = await login(server.baseUrl, 'agent', 'agent-password');
  let counter = 100000;
  async function createOrder(index) {
    counter += 1;
    const reference = `ORD-${String(counter % 900000 + 100000)}`;
    const response = await fetch(`${server.baseUrl}/orders`, {
      method: 'POST',
      redirect: 'manual',
      headers: headers(agent, { 'content-type': 'application/json' }),
      body: JSON.stringify({
        csrf: agent.csrf,
        reference,
        customerName: `Customer ${index}`,
        customerEmail: `customer${index}@example.com`,
        items: [{ sku: 'SKU-000001', quantity: 2, unitPriceCents: 1299 }],
      }),
    });
    if (response.status !== 201) {
      throw new Error(`order creation failed with ${response.status}: ${await response.text()}`);
    }
    await response.json();
  }
  await createOrder(0);

  const readHtml = await measureOperation(warmIterations, async () => {
    const response = await fetch(`${server.baseUrl}/orders`, { headers: headers(agent) });
    const body = await response.text();
    if (response.status !== 200 || !body.includes('<h1>Orders</h1>')) {
      throw new Error(`unexpected order list response ${response.status}`);
    }
  });
  const exportJson = await measureOperation(warmIterations, async () => {
    const response = await fetch(`${server.baseUrl}/orders/export.json`, { headers: headers(agent) });
    const body = await response.json();
    if (response.status !== 200 || !Array.isArray(body.orders)) {
      throw new Error(`unexpected export response ${response.status}`);
    }
  });
  const transactionalCreate = await measureOperation(mutationIterations, createOrder);

  const concurrency = 10;
  const perWorker = ci ? 5 : 20;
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
  const totalMs = now() - started;
  return {
    readHtml,
    exportJson,
    transactionalCreate,
    concurrentRead: {
      concurrency,
      totalRequests: concurrency * perWorker,
      totalMs,
      throughputRequestsPerSecond: (concurrency * perWorker * 1000) / totalMs,
    },
    residentSetAfterWarmupMiB: rssMiB(server.child.pid),
    measurementNote: 'single-process local loopback measurements; comparative only, not deployed-system capacity evidence',
  };
}

async function main() {
  const tempRoot = mkdtempSync(join(tmpdir(), 'decision-workload-probe-'));
  let server;
  try {
    const structure = structuralInventory();
    const cold = await measureColdStart(tempRoot);
    const warmDbPath = join(tempRoot, 'warm.sqlite');
    provisionDatabase(warmDbPath);
    server = await startServer(warmDbPath);
    const warm = await measureWarm(server, tempRoot);
    const artifact = {
      schemaVersion: 1,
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
    if (server) {
      await stopServer(server);
    }
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

await main();
