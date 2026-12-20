#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const failures = [];

function read(path) {
  return readFileSync(path, 'utf8');
}

function check(condition, message) {
  if (!condition) {
    failures.push(message);
  }
}

function checkSame(left, right) {
  check(read(left) === read(right), `${left} must remain identical to ${right} for D2 isolation`);
}

for (const variant of ['itty-routing', 'typebox-validation', 'kita-rendering', 'drizzle-persistence']) {
  checkSame(`src/decision-workload/${variant}/server.ts`, 'src/decision-workload/native/server.ts');
}
checkSame('src/decision-workload/itty-routing/validation.ts', 'src/decision-workload/native/validation.ts');
checkSame('src/decision-workload/typebox-validation/app.ts', 'src/decision-workload/native/app.ts');

const nativeApp = read('src/decision-workload/native/app.ts');
const kitaApp = read('src/decision-workload/kita-rendering/app.ts');
check(kitaApp === nativeApp.replace("../shared/views", "./views"), 'kita-rendering app must differ from native only by the rendering module import');
checkSame('src/decision-workload/kita-rendering/validation.ts', 'src/decision-workload/native/validation.ts');

const drizzleApp = read('src/decision-workload/drizzle-persistence/app.ts');
check(drizzleApp === nativeApp.replace("import { OrderStore } from '../shared/store';", "import { OrderStore } from './store';"), 'drizzle-persistence app must differ from native only by the persistence module import');
checkSame('src/decision-workload/drizzle-persistence/validation.ts', 'src/decision-workload/native/validation.ts');

if (failures.length > 0) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log('D2 variant isolation accepted');
