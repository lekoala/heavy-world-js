.PHONY: check build build-aot build-transfer bench-aot-ci bench-aot bench-transfer-ci bench-transfer ci clean

check:
	bun check --no-script src
	node --check bin/aot-probe.mjs
	node --check bin/transfer-probe.mjs
	node --check bin/transfer-load-client.mjs
	node --check bin/lib/raw-http.mjs
	node --check scripts/build-aot-probe.mjs
	node --check scripts/build-transfer-probe.mjs
	node --check tests/assert-aot-probe.mjs
	node --check tests/assert-transfer-probe.mjs

build: build-aot build-transfer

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

ci: check bench-aot-ci bench-transfer-ci

clean:
	rm -rf dist artifacts dist-transfer artifacts-transfer
