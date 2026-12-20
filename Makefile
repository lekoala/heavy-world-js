.PHONY: check build build-aot build-transfer build-validation build-validation-ci build-validation-full bench-aot-ci bench-aot bench-transfer-ci bench-transfer bench-type-validation-t1 bench-type-validation-t2-ci bench-type-validation-t2 bench-compiler-provisioning-ci bench-compiler-provisioning bench-rendering-ci bench-rendering bench-decision-workload-ci bench-decision-workload bench-decision-workload-d3-ci bench-decision-workload-d3 bench-validation-scaling-ci bench-validation-scaling test-decision-workload test-decision-workload-d3 build-tooling bench-tooling-ci bench-tooling bench-aot-oriented-ci bench-aot-oriented bench-aot-factorial-ci bench-aot-factorial bench-development-loop-ci bench-development-loop docs check-public-pages ci clean

check:
	bun check --no-script src
	node --check bin/aot-probe.mjs
	node --check bin/transfer-probe.mjs
	node --check bin/transfer-load-client.mjs
	node --check bin/lib/raw-http.mjs
	node --check scripts/build-aot-probe.mjs
	node --check scripts/build-transfer-probe.mjs
	node --check scripts/build-validation-lifecycle.mjs
	bun check --no-script scripts/build-validation-bundle.ts
	node --check tests/assert-aot-probe.mjs
	node --check tests/assert-transfer-probe.mjs
	node --check tests/assert-type-validation-t1.mjs
	node --check tests/assert-type-validation-t2.mjs
	node --check bin/validation-lifecycle-probe.mjs
	node --check bin/compiler-provisioning-tax.mjs
	node --check tests/assert-compiler-provisioning-tax.mjs
	node --check bin/rendering-economics-probe.mjs
	node --check tests/assert-rendering-economics.mjs
	node --check bin/decision-workload-probe.mjs
	node --check bin/decision-workload-d3-probe.mjs
	node --check scripts/build-tooling-economics.mjs
	node --check bin/tooling-economics-probe.mjs
	node --check tests/assert-tooling-economics.mjs
	node --check scripts/build-aot-oriented-design.mjs
	node --check bin/aot-oriented-design-probe.mjs
	node --check tests/assert-aot-oriented-design.mjs
	node --check scripts/build-aot-oriented-factorial.mjs
	node --check bin/aot-oriented-factorial-probe.mjs
	node --check tests/assert-aot-oriented-factorial.mjs
	node --check scripts/build-development-loop.mjs
	node --check bin/development-loop-economics-probe.mjs
	node --check tests/assert-development-loop-economics.mjs
	node --check tests/assert-decision-workload.mjs
	node --check tests/decision-workload-contract.mjs
	node --check tests/decision-workload-d3-contract.mjs
	node --check tests/assert-decision-workload-d3.mjs
	node --check tests/assert-d2-isolation.mjs
	node --check tests/assert-d2-boundary-diagnostics.mjs
	node --check tests/assert-validation-scaling.mjs
	bun check --no-script bin/decision-workload-boundary-probe.ts
	bun check --no-script bin/validation-scaling-probe.ts
	bun check --no-script scripts/provision-decision-workload-db.ts
	bun check --no-script scripts/assert-order-transaction.ts
	node --check scripts/build-public-pages.mjs
	node --check tests/assert-public-pages.mjs

build: build-aot build-transfer build-validation

build-aot:
	node scripts/build-aot-probe.mjs

build-transfer:
	node scripts/build-transfer-probe.mjs

bench-aot-ci: build-aot
	AOT_PROBE_PROFILE=ci node bin/aot-probe.mjs --output benchmarks/results/ci-aot-probe.json
	node tests/assert-aot-probe.mjs benchmarks/results/ci-aot-probe.json

bench-aot: build-aot
	AOT_PROBE_PROFILE=full node bin/aot-probe.mjs --output benchmarks/results/aot-probe.json
	node tests/assert-aot-probe.mjs benchmarks/results/aot-probe.json

bench-transfer-ci: build-transfer
	TRANSFER_PROBE_PROFILE=ci node bin/transfer-probe.mjs --output benchmarks/results/ci-transfer-probe.json
	node tests/assert-transfer-probe.mjs benchmarks/results/ci-transfer-probe.json

bench-transfer: build-transfer
	TRANSFER_PROBE_PROFILE=full node bin/transfer-probe.mjs --output benchmarks/results/transfer-probe.json
	node tests/assert-transfer-probe.mjs benchmarks/results/transfer-probe.json

build-validation: build-validation-ci

build-validation-ci:
	VALIDATION_BUILD_PROFILE=ci node scripts/build-validation-lifecycle.mjs

build-validation-full:
	VALIDATION_BUILD_PROFILE=full node scripts/build-validation-lifecycle.mjs

bench-type-validation-t2-ci: build-validation-ci
	VALIDATION_PROBE_PROFILE=ci node bin/validation-lifecycle-probe.mjs --output benchmarks/results/ci-type-validation-lifecycle.json
	node tests/assert-type-validation-t2.mjs benchmarks/results/ci-type-validation-lifecycle.json benchmarks/results/ci-type-validation-lifecycle-build.json

bench-type-validation-t2: build-validation-full
	VALIDATION_PROBE_PROFILE=full node bin/validation-lifecycle-probe.mjs --output benchmarks/results/type-validation-lifecycle.json
	node tests/assert-type-validation-t2.mjs benchmarks/results/type-validation-lifecycle.json benchmarks/results/type-validation-lifecycle-build.json

bench-compiler-provisioning-ci:
	COMPILER_PROVISIONING_PROFILE=ci node bin/compiler-provisioning-tax.mjs --output benchmarks/results/ci-compiler-provisioning-tax.json
	node tests/assert-compiler-provisioning-tax.mjs benchmarks/results/ci-compiler-provisioning-tax.json

bench-compiler-provisioning:
	COMPILER_PROVISIONING_PROFILE=full node bin/compiler-provisioning-tax.mjs --output benchmarks/results/compiler-provisioning-tax.json
	node tests/assert-compiler-provisioning-tax.mjs benchmarks/results/compiler-provisioning-tax.json

bench-rendering-ci:
	RENDERING_PROBE_PROFILE=ci node bin/rendering-economics-probe.mjs --output benchmarks/results/ci-rendering-economics.json
	node tests/assert-rendering-economics.mjs benchmarks/results/ci-rendering-economics.json

bench-rendering:
	RENDERING_PROBE_PROFILE=full node bin/rendering-economics-probe.mjs --output benchmarks/results/rendering-economics.json
	node tests/assert-rendering-economics.mjs benchmarks/results/rendering-economics.json

test-decision-workload:
	node tests/assert-d2-isolation.mjs
	node tests/decision-workload-contract.mjs --variant=native
	node tests/decision-workload-contract.mjs --variant=hono
	node tests/decision-workload-contract.mjs --variant=elysia
	node tests/decision-workload-contract.mjs --variant=itty-routing
	node tests/decision-workload-contract.mjs --variant=typebox-validation
	node tests/decision-workload-contract.mjs --variant=kita-rendering
	node tests/decision-workload-contract.mjs --variant=drizzle-persistence

bench-decision-workload-ci: test-decision-workload
	node bin/decision-workload-probe.mjs --ci --variant=native --artifact benchmarks/results/ci-decision-workload-native.json
	node tests/assert-decision-workload.mjs benchmarks/results/ci-decision-workload-native.json
	node bin/decision-workload-probe.mjs --ci --variant=hono --artifact benchmarks/results/ci-decision-workload-hono.json
	node tests/assert-decision-workload.mjs benchmarks/results/ci-decision-workload-hono.json
	node bin/decision-workload-probe.mjs --ci --variant=elysia --artifact benchmarks/results/ci-decision-workload-elysia.json
	node tests/assert-decision-workload.mjs benchmarks/results/ci-decision-workload-elysia.json
	node bin/decision-workload-probe.mjs --ci --variant=itty-routing --artifact benchmarks/results/ci-decision-workload-itty-routing.json
	node tests/assert-decision-workload.mjs benchmarks/results/ci-decision-workload-itty-routing.json
	node bin/decision-workload-probe.mjs --ci --variant=typebox-validation --artifact benchmarks/results/ci-decision-workload-typebox-validation.json
	node tests/assert-decision-workload.mjs benchmarks/results/ci-decision-workload-typebox-validation.json
	node bin/decision-workload-probe.mjs --ci --variant=kita-rendering --artifact benchmarks/results/ci-decision-workload-kita-rendering.json
	node tests/assert-decision-workload.mjs benchmarks/results/ci-decision-workload-kita-rendering.json
	node bin/decision-workload-probe.mjs --ci --variant=drizzle-persistence --artifact benchmarks/results/ci-decision-workload-drizzle-persistence.json
	node tests/assert-decision-workload.mjs benchmarks/results/ci-decision-workload-drizzle-persistence.json
	bun bin/decision-workload-boundary-probe.ts --ci --artifact benchmarks/results/ci-decision-workload-d2-boundary-diagnostics.json
	node tests/assert-d2-boundary-diagnostics.mjs benchmarks/results/ci-decision-workload-d2-boundary-diagnostics.json

bench-decision-workload: test-decision-workload
	node bin/decision-workload-probe.mjs --variant=native --artifact benchmarks/results/decision-workload-native.json
	node tests/assert-decision-workload.mjs benchmarks/results/decision-workload-native.json
	node bin/decision-workload-probe.mjs --variant=hono --artifact benchmarks/results/decision-workload-hono.json
	node tests/assert-decision-workload.mjs benchmarks/results/decision-workload-hono.json
	node bin/decision-workload-probe.mjs --variant=elysia --artifact benchmarks/results/decision-workload-elysia.json
	node tests/assert-decision-workload.mjs benchmarks/results/decision-workload-elysia.json
	node bin/decision-workload-probe.mjs --variant=itty-routing --artifact benchmarks/results/decision-workload-itty-routing.json
	node tests/assert-decision-workload.mjs benchmarks/results/decision-workload-itty-routing.json
	node bin/decision-workload-probe.mjs --variant=typebox-validation --artifact benchmarks/results/decision-workload-typebox-validation.json
	node tests/assert-decision-workload.mjs benchmarks/results/decision-workload-typebox-validation.json
	node bin/decision-workload-probe.mjs --variant=kita-rendering --artifact benchmarks/results/decision-workload-kita-rendering.json
	node tests/assert-decision-workload.mjs benchmarks/results/decision-workload-kita-rendering.json
	node bin/decision-workload-probe.mjs --variant=drizzle-persistence --artifact benchmarks/results/decision-workload-drizzle-persistence.json
	node tests/assert-decision-workload.mjs benchmarks/results/decision-workload-drizzle-persistence.json
	bun bin/decision-workload-boundary-probe.ts --artifact benchmarks/results/decision-workload-d2-boundary-diagnostics.json
	node tests/assert-d2-boundary-diagnostics.mjs benchmarks/results/decision-workload-d2-boundary-diagnostics.json

test-decision-workload-d3:
	node --check tests/decision-workload-d3-contract.mjs

bench-decision-workload-d3-ci: test-decision-workload-d3
	node bin/decision-workload-d3-probe.mjs --ci --artifact benchmarks/results/ci-decision-workload-d3-evolution-economics.json
	node tests/assert-decision-workload-d3.mjs benchmarks/results/ci-decision-workload-d3-evolution-economics.json

bench-decision-workload-d3: test-decision-workload-d3
	node bin/decision-workload-d3-probe.mjs --artifact benchmarks/results/decision-workload-d3-evolution-economics.json
	node tests/assert-decision-workload-d3.mjs benchmarks/results/decision-workload-d3-evolution-economics.json

bench-validation-scaling-ci:
	bun bin/validation-scaling-probe.ts --ci --artifact benchmarks/results/ci-validation-scaling-economics.json
	node tests/assert-validation-scaling.mjs benchmarks/results/ci-validation-scaling-economics.json

bench-validation-scaling:
	bun bin/validation-scaling-probe.ts --artifact benchmarks/results/validation-scaling-economics.json
	node tests/assert-validation-scaling.mjs benchmarks/results/validation-scaling-economics.json

build-tooling:
	node scripts/build-tooling-economics.mjs

bench-tooling-ci:
	TOOLING_ECONOMICS_PROFILE=ci node scripts/build-tooling-economics.mjs
	TOOLING_ECONOMICS_PROFILE=ci node bin/tooling-economics-probe.mjs --output benchmarks/results/ci-tooling-economics.json
	node tests/assert-tooling-economics.mjs benchmarks/results/ci-tooling-economics.json

bench-tooling:
	TOOLING_ECONOMICS_PROFILE=full node scripts/build-tooling-economics.mjs
	TOOLING_ECONOMICS_PROFILE=full node bin/tooling-economics-probe.mjs --output benchmarks/results/tooling-economics.json
	node tests/assert-tooling-economics.mjs benchmarks/results/tooling-economics.json

bench-aot-oriented-ci:
	AOT_ORIENTED_PROFILE=ci node scripts/build-aot-oriented-design.mjs
	AOT_ORIENTED_PROFILE=ci node bin/aot-oriented-design-probe.mjs --output benchmarks/results/ci-aot-oriented-design.json
	node tests/assert-aot-oriented-design.mjs benchmarks/results/ci-aot-oriented-design.json

bench-aot-oriented:
	AOT_ORIENTED_PROFILE=full node scripts/build-aot-oriented-design.mjs
	AOT_ORIENTED_PROFILE=full node bin/aot-oriented-design-probe.mjs --output benchmarks/results/aot-oriented-design.json
	node tests/assert-aot-oriented-design.mjs benchmarks/results/aot-oriented-design.json

bench-aot-factorial-ci:
	AOT_FACTORIAL_PROFILE=ci node scripts/build-aot-oriented-factorial.mjs
	AOT_FACTORIAL_PROFILE=ci node bin/aot-oriented-factorial-probe.mjs --output benchmarks/results/ci-aot-oriented-factorial.json
	node tests/assert-aot-oriented-factorial.mjs benchmarks/results/ci-aot-oriented-factorial.json

bench-aot-factorial:
	AOT_FACTORIAL_PROFILE=full node scripts/build-aot-oriented-factorial.mjs
	AOT_FACTORIAL_PROFILE=full node bin/aot-oriented-factorial-probe.mjs --output benchmarks/results/aot-oriented-factorial.json
	node tests/assert-aot-oriented-factorial.mjs benchmarks/results/aot-oriented-factorial.json

bench-development-loop-ci:
	DEVELOPMENT_LOOP_PROFILE=ci node scripts/build-development-loop.mjs
	DEVELOPMENT_LOOP_PROFILE=ci node bin/development-loop-economics-probe.mjs --output benchmarks/results/ci-development-loop-economics.json
	node tests/assert-development-loop-economics.mjs benchmarks/results/ci-development-loop-economics.json

bench-development-loop:
	DEVELOPMENT_LOOP_PROFILE=full node scripts/build-development-loop.mjs
	DEVELOPMENT_LOOP_PROFILE=full node bin/development-loop-economics-probe.mjs --output benchmarks/results/development-loop-economics.json
	node tests/assert-development-loop-economics.mjs benchmarks/results/development-loop-economics.json

bench-type-validation-t1:
	bun src/type-validation/t1-probe.ts --output benchmarks/results/type-validation-t1.json
	node tests/assert-type-validation-t1.mjs benchmarks/results/type-validation-t1.json

docs:
	node scripts/build-public-pages.mjs

check-public-pages:
	node scripts/build-public-pages.mjs --check
	node tests/assert-public-pages.mjs

ci: check check-public-pages bench-aot-ci bench-transfer-ci bench-type-validation-t1 bench-type-validation-t2-ci bench-compiler-provisioning-ci bench-rendering-ci bench-decision-workload-ci bench-tooling-ci bench-aot-oriented-ci bench-aot-factorial-ci bench-development-loop-ci bench-decision-workload-d3-ci bench-validation-scaling-ci

clean:
	rm -rf dist artifacts dist-transfer artifacts-transfer dist-validation artifacts-validation generated-validation artifacts-tooling artifacts-dt3 artifacts-dt3-factorial artifacts-dle
