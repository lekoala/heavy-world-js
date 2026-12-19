.PHONY: check build bench-aot-ci bench-aot ci clean

check:
	bun check --no-script src
	node --check bin/aot-probe.mjs
	node --check scripts/build-aot-probe.mjs
	node --check tests/assert-aot-probe.mjs

build:
	node scripts/build-aot-probe.mjs

bench-aot-ci: build
	AOT_PROBE_PROFILE=ci node bin/aot-probe.mjs --output benchmarks/results/ci-aot-probe.json
	node tests/assert-aot-probe.mjs benchmarks/results/ci-aot-probe.json

bench-aot: build
	AOT_PROBE_PROFILE=full node bin/aot-probe.mjs --output benchmarks/results/aot-probe.json
	node tests/assert-aot-probe.mjs benchmarks/results/aot-probe.json

ci: check bench-aot-ci

clean:
	rm -rf dist artifacts
