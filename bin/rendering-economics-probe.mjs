#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform as osPlatform, release as osRelease, arch as osArch } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profileName = process.env.RENDERING_PROBE_PROFILE ?? 'full';
const profiles = {
  ci: { samples: 5, warmupSamples: 1, documentsPerSample: 20, firstByteSamples: 3, firstByteRepetitions: 100 },
  full: { samples: 9, warmupSamples: 2, documentsPerSample: 60, firstByteSamples: 5, firstByteRepetitions: 200 },
};
const profile = profiles[profileName];
if (profile === undefined) {
  throw new Error(`unknown rendering probe profile: ${profileName}`);
}

const outputIndex = process.argv.indexOf('--output');
const outputPath = outputIndex === -1 ? null : process.argv[outputIndex + 1];
const runtimeNameIndex = process.argv.indexOf('--runtime-name');
const runtimeName = runtimeNameIndex === -1 ? null : process.argv[runtimeNameIndex + 1];
const workerMode = process.argv.includes('--worker');

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function createPayload(kind, itemCount = 80) {
  const escaping = kind === 'escape-heavy';
  const marker = escaping ? '<script>alert("x")</script>' : 'Order desk';
  const customer = escaping ? 'A&B <Wholesale> "Prime"' : 'Alpha Wholesale North';
  const footerNote = escaping ? 'Use & verify <every> "escape" \'path\'' : 'Generated for the northern warehouse';
  const items = [];
  for (let index = 0; index < itemCount; index += 1) {
    items.push({
      name: escaping ? `Part <${index}> & "heavy" ${marker}` : `Precision fastener ${index}`,
      sku: escaping ? `SKU&${index}<east>` : `SKU-${String(index).padStart(4, '0')}`,
      note: escaping ? `Inspect & escape <batch ${index}> ${marker}` : `Batch ${index % 7}, shelf ${index % 11}`,
      price: escaping ? `EUR ${index + 10}<net>&tax` : `EUR ${index + 10}.00`,
    });
  }
  return {
    reference: escaping ? 'R<2026>&"raw"' : 'R-2026-0042',
    customer,
    footerNote,
    items,
  };
}

function documentPrefix(payload, escapeValue) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Order report</title></head><body><main><h1>Order ${escapeValue(payload.reference)}</h1><section><h2>${escapeValue(payload.customer)}</h2><table><thead><tr><th>Name</th><th>SKU</th><th>Note</th><th>Price</th></tr></thead><tbody>`;
}

function itemPrefix() {
  return '<tr><td>';
}

function itemMiddle() {
  return '</td><td>';
}

function itemSuffix() {
  return '</td></tr>';
}

function documentSuffix(payload, escapeValue) {
  return `</tbody></table></section><footer>${escapeValue(payload.footerNote)}</footer></main></body></html>`;
}

function renderConcatFlat(payload) {
  let output = '';
  output += `<!doctype html><html><head><meta charset="utf-8"><title>Order report</title></head><body><main><h1>Order ${escapeHtml(payload.reference)}</h1><section><h2>${escapeHtml(payload.customer)}</h2><table><thead><tr><th>Name</th><th>SKU</th><th>Note</th><th>Price</th></tr></thead><tbody>`;
  for (const item of payload.items) {
    output += `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.sku)}</td><td>${escapeHtml(item.note)}</td><td>${escapeHtml(item.price)}</td></tr>`;
  }
  output += `</tbody></table></section><footer>${escapeHtml(payload.footerNote)}</footer></main></body></html>`;
  return output;
}

function pushItem(chunks, item, escapeValue) {
  chunks.push(itemPrefix(), escapeValue(item.name), itemMiddle(), escapeValue(item.sku), itemMiddle(), escapeValue(item.note), itemMiddle(), escapeValue(item.price), itemSuffix());
}

function renderArrayFlat(payload, escapeValue = escapeHtml) {
  const chunks = [documentPrefix(payload, escapeValue)];
  for (const item of payload.items) {
    pushItem(chunks, item, escapeValue);
  }
  chunks.push(documentSuffix(payload, escapeValue));
  return chunks.join('');
}

function renderArrayItemPartials(payload) {
  const chunks = [documentPrefix(payload, escapeHtml)];
  for (const item of payload.items) {
    const itemChunks = [];
    pushItem(itemChunks, item, escapeHtml);
    chunks.push(itemChunks.join(''));
  }
  chunks.push(documentSuffix(payload, escapeHtml));
  return chunks.join('');
}

class HtmlChunks {
  constructor(chunks) {
    this.chunks = chunks;
  }
}

function appendTaggedValue(chunks, value) {
  if (value instanceof HtmlChunks) {
    for (const chunk of value.chunks) {
      chunks.push(chunk);
    }
  } else if (Array.isArray(value)) {
    for (const entry of value) {
      appendTaggedValue(chunks, entry);
    }
  } else {
    chunks.push(escapeHtml(value));
  }
}

function html(strings, ...values) {
  const chunks = [];
  for (let index = 0; index < strings.length; index += 1) {
    chunks.push(strings[index]);
    if (index < values.length) {
      appendTaggedValue(chunks, values[index]);
    }
  }
  return new HtmlChunks(chunks);
}

function renderTaggedNested(payload) {
  const rows = payload.items.map((item) => html`<tr><td>${item.name}</td><td>${item.sku}</td><td>${item.note}</td><td>${item.price}</td></tr>`);
  const document = html`<!doctype html><html><head><meta charset="utf-8"><title>Order report</title></head><body><main><h1>Order ${payload.reference}</h1><section><h2>${payload.customer}</h2><table><thead><tr><th>Name</th><th>SKU</th><th>Note</th><th>Price</th></tr></thead><tbody>${rows}</tbody></table></section><footer>${payload.footerNote}</footer></main></body></html>`;
  return document;
}

function* renderGeneratorStream(payload) {
  yield `<!doctype html><html><head><meta charset="utf-8"><title>Order report</title></head><body><main><h1>Order `;
  yield escapeHtml(payload.reference);
  yield '</h1><section><h2>';
  yield escapeHtml(payload.customer);
  yield '</h2><table><thead><tr><th>Name</th><th>SKU</th><th>Note</th><th>Price</th></tr></thead><tbody>';
  for (const item of payload.items) {
    yield '<tr><td>';
    yield escapeHtml(item.name);
    yield '</td><td>';
    yield escapeHtml(item.sku);
    yield '</td><td>';
    yield escapeHtml(item.note);
    yield '</td><td>';
    yield escapeHtml(item.price);
    yield '</td></tr>';
  }
  yield '</tbody></table></section><footer>';
  yield escapeHtml(payload.footerNote);
  yield '</footer></main></body></html>';
}

const strategies = {
  'concat-flat-escaped': {
    kind: 'materialized-string',
    materialization: 'incremental string concatenation',
    escapeGuarantee: 'dynamic text interpolated through escapeHtml',
    render: renderConcatFlat,
  },
  'array-flat-escaped': {
    kind: 'materialized-string',
    materialization: 'flat chunk array joined once',
    escapeGuarantee: 'dynamic text interpolated through escapeHtml',
    render: renderArrayFlat,
  },
  'array-item-partials-escaped': {
    kind: 'materialized-string',
    materialization: 'one intermediate string per item plus final join',
    escapeGuarantee: 'dynamic text interpolated through escapeHtml',
    render: renderArrayItemPartials,
  },
  'tagged-nested-escaped': {
    kind: 'materialized-string',
    materialization: 'nested tagged-template chunk tree flattened and joined once',
    escapeGuarantee: 'dynamic text interpolated through escapeHtml; nested tagged output remains safe chunks',
    render: renderTaggedNested,
  },
  'generator-stream-escaped': {
    kind: 'chunk-stream',
    materialization: 'lazy generator chunks consumed without a document string',
    escapeGuarantee: 'dynamic text interpolated through escapeHtml',
    render: renderGeneratorStream,
  },
  'array-flat-trusted-control': {
    kind: 'materialized-string',
    materialization: 'flat chunk array joined once',
    escapeGuarantee: 'trusted control: dynamic text inserted without escaping',
    render: (payload) => renderArrayFlat(payload, (value) => String(value)),
    control: true,
  },
};

function canonicalText(strategy, payload) {
  const rendered = strategy.render(payload);
  if (typeof rendered === 'string') {
    return rendered;
  }
  if (rendered instanceof HtmlChunks) {
    return rendered.chunks.join('');
  }
  return Array.from(rendered).join('');
}

function consumeRendered(strategy, payload) {
  const rendered = strategy.render(payload);
  let bytes = 0;
  let chunks = 0;
  if (typeof rendered === 'string') {
    return { bytes: rendered.length, chunks: 1, intermediatePieces: null };
  }
  if (rendered instanceof HtmlChunks) {
    const text = rendered.chunks.join('');
    return { bytes: text.length, chunks: 1, intermediatePieces: rendered.chunks.length };
  }
  for (const chunk of rendered) {
    bytes += chunk.length;
    chunks += 1;
  }
  return { bytes, chunks, intermediatePieces: chunks };
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function collectGarbage() {
  if (typeof globalThis.gc === 'function') {
    globalThis.gc();
  } else if (typeof globalThis.Bun?.gc === 'function') {
    globalThis.Bun.gc(true);
  }
}

function correctnessEvidence(text) {
  return {
    sha256: sha256(text),
    bytes: text.length,
    asciiOnly: !/[^\u0000-\u007f]/.test(text),
    containsRawScript: text.includes('<script>alert("x")</script>'),
    containsEscapedScript: text.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'),
    containsRawLessThanBatch: text.includes('<batch'),
    containsEscapedBatch: text.includes('&lt;batch'),
  };
}

function measureFirstByteLatency(strategy, payload) {
  let blackHole = 0;
  for (let warmup = 0; warmup < 20; warmup += 1) {
    const rendered = strategy.render(payload);
    if (typeof rendered === 'string') {
      blackHole += rendered.charCodeAt(0);
    } else if (rendered instanceof HtmlChunks) {
      blackHole += rendered.chunks.join('').charCodeAt(0);
    } else {
      blackHole += rendered.next().value.charCodeAt(0);
    }
  }

  const batchMicroseconds = [];
  for (let sample = 0; sample < profile.firstByteSamples; sample += 1) {
    collectGarbage();
    const started = performance.now();
    for (let repetition = 0; repetition < profile.firstByteRepetitions; repetition += 1) {
      const rendered = strategy.render(payload);
      if (typeof rendered === 'string') {
        blackHole += rendered.charCodeAt(0);
      } else if (rendered instanceof HtmlChunks) {
        blackHole += rendered.chunks.join('').charCodeAt(0);
      } else {
        blackHole += rendered.next().value.charCodeAt(0);
      }
    }
    batchMicroseconds.push(((performance.now() - started) * 1000) / profile.firstByteRepetitions);
  }
  return {
    samples: batchMicroseconds,
    repetitionsPerSample: profile.firstByteRepetitions,
    microsecondsPerDocument: median(batchMicroseconds),
    meaning: 'batched median time until the first byte is available to an in-memory consumer; materialized strategies must finish the document, while the generator only has to yield its first chunk',
    blackHole,
  };
}

function benchmarkStrategy(strategy, payload) {
  const canonical = canonicalText(strategy, payload);
  const correctness = correctnessEvidence(canonical);
  for (let warmup = 0; warmup < profile.warmupSamples; warmup += 1) {
    for (let index = 0; index < profile.documentsPerSample; index += 1) {
      consumeRendered(strategy, payload);
    }
  }

  const samples = [];
  let blackHole = 0;
  for (let sample = 0; sample < profile.samples; sample += 1) {
    collectGarbage();
    const started = performance.now();
    let bytes = 0;
    let chunks = 0;
    let intermediatePieces = 0;
    for (let index = 0; index < profile.documentsPerSample; index += 1) {
      const consumed = consumeRendered(strategy, payload);
      bytes += consumed.bytes;
      chunks += consumed.chunks;
      intermediatePieces += consumed.intermediatePieces ?? 0;
    }
    const elapsedMs = performance.now() - started;
    blackHole = (blackHole + bytes + chunks + intermediatePieces) % 1_000_003;
    samples.push({
      elapsedMs,
      msPerDocument: elapsedMs / profile.documentsPerSample,
      bytes,
      chunks,
      intermediatePieces,
    });
  }

  const medianMsPerDocument = median(samples.map((sample) => sample.msPerDocument));
  const firstByte = measureFirstByteLatency(strategy, payload);
  return {
    materialization: strategy.materialization,
    escapeGuarantee: strategy.escapeGuarantee,
    control: strategy.control === true,
    kind: strategy.kind,
    correctness,
    consumedChunksPerDocument: consumeRendered(strategy, payload).chunks,
    intermediatePiecesPerDocument: consumeRendered(strategy, payload).intermediatePieces,
    samples,
    medianMsPerDocument,
    medianDocumentsPerSecond: medianMsPerDocument > 0 ? 1000 / medianMsPerDocument : null,
    firstByte,
    blackHole,
  };
}

function measureWorker() {
  const payloads = {
    plain: createPayload('plain'),
    'escape-heavy': createPayload('escape-heavy'),
  };
  const workloadEvidence = {};
  const strategyResults = {};
  for (const [workloadName, payload] of Object.entries(payloads)) {
    workloadEvidence[workloadName] = {
      itemCount: payload.items.length,
      escapingInput: workloadName === 'escape-heavy',
    };
    for (const [strategyName, strategy] of Object.entries(strategies)) {
      strategyResults[`${workloadName}/${strategyName}`] = benchmarkStrategy(strategy, payload);
    }
  }
  return {
    runtime: {
      label: runtimeName ?? process.execPath,
      executable: process.execPath,
      version: globalThis.Bun?.version ?? process.version,
      revision: globalThis.Bun?.revision ?? null,
      processVersion: process.version,
      platform: `${process.platform} ${process.arch}`,
    },
    benchmarkShape: {
      ...profile,
      itemCountPerDocument: payloads.plain.items.length,
    },
    workloads: workloadEvidence,
    strategies: strategyResults,
  };
}

function runWorker(command, args, label) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`${label} rendering worker failed: ${result.stderr.slice(-2000)}`);
  }
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`${label} rendering worker returned invalid JSON: ${error.message}: ${result.stdout.slice(-500)}`);
  }
}

if (workerMode) {
  process.stdout.write(`${JSON.stringify(measureWorker(), null, 2)}\n`);
} else {
  const scriptPath = fileURLToPath(import.meta.url);
  const nodeResult = runWorker(process.execPath, ['--expose-gc', scriptPath, '--worker', '--runtime-name', 'node'], 'node');
  const bunBinary = process.env.BUN_BIN ?? 'bun';
  const bunResult = runWorker(bunBinary, [scriptPath, '--worker', '--runtime-name', 'bun'], 'bun');
  const artifact = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    profile: profileName,
    environment: {
      platform: `${osPlatform()} ${osArch()} ${osRelease()}`,
      logicalCpus: cpus().length,
      nodeCommandVersion: process.version,
      bunVersion: globalThis.Bun?.version ?? null,
    },
    methodology: [
      'all escaped strategies must produce byte-identical canonical HTML for the same workload',
      'the trusted control deliberately omits escaping to measure the scanning/replacement cost without claiming the same output contract',
      'plain input isolates scanning cost because no replacement is required; escape-heavy input adds replacement-heavy dynamic text',
      'streaming means lazy chunk generation consumed by an in-memory sink; it does not measure socket backpressure, network transport or UTF-8 output encoding',
      'the workload is ASCII-only, so JavaScript string length is also the UTF-8 byte count for the measured output',
      'first-byte latency is an in-memory producer-side proxy that reads the first code unit; it is not HTTP time-to-first-byte and may include runtime string representation work',
      'medians hide allocation/GC tails; this feasibility probe compares composition/materialization shapes rather than declaring a universal rendering winner',
    ],
    runtimes: {
      node: nodeResult,
      bun: bunResult,
    },
  };
  const json = `${JSON.stringify(artifact, null, 2)}\n`;
  if (outputPath !== null && outputPath !== undefined) {
    mkdirSync(dirname(resolve(outputPath)), { recursive: true });
    writeFileSync(resolve(outputPath), json);
  } else {
    process.stdout.write(json);
  }
}
