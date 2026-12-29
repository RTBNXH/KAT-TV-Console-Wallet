// Offline mock tests for gateway-list.mjs — no network, no keys.
// Run: node tests/test_gateway_list.mjs
import assert from 'node:assert';
import { GATEWAYS, GENESIS, probeAll, formatRow } from '../lib/gateway-list.mjs';

const HASH = 'aa'.repeat(32);
function status(over = {}) {
  return { chain: 'test', height: 4676, bestHash: HASH, peers: 3,
    indexerHeight: 4676, indexerLag: 0, inscriptions: 944, ...over };
}
function witness(gw, over = {}) {
  return { chain: 'test', genesisHash: GENESIS, gateway: gw.id,
    pubkey: gw.witnessPubkey, sig: 'AAAA', height: 4676, bestHash: HASH,
    expiresAt: 9999999999, ...over };
}
// Mock fetch: map of base -> {status, witness} or Error. Witness sig is
// not really verified here (subtle stub returns UNVERIFIED path by
// throwing on importKey, like a browser without Ed25519).
function mockFetch(map) {
  return async (url) => {
    for (const gw of GATEWAYS) {
      if (url === gw.base + '/status' || url === gw.base + '/witness') {
        const entry = map[gw.id];
        if (!entry || entry instanceof Error) throw entry || new Error('down');
        const body = url.endsWith('/status') ? entry.status : entry.witness;
        if (body instanceof Error) throw body;
        return { ok: true, json: async () => body };
      }
    }
    throw new Error('unexpected url ' + url);
  };
}
const noEd = { importKey: async () => { throw new Error('no ed25519'); } };
const allUp = (over2 = {}, over3 = {}) => mockFetch({
  gateway1: { status: status() },
  gateway2: { status: status({ inscriptions: 441, ...over2 }), witness: witness(GATEWAYS[1]) },
  gateway3: { status: status({ inscriptions: 441, ...over3 }), witness: witness(GATEWAYS[2]) },
});

// 1. All three agree; rows carry height/peers/lag/source; RAK degraded.
let s = await probeAll(allUp(), { subtle: noEd });
assert.equal(s.state, 'agree');
assert.equal(s.warning, null);
assert.match(s.summary, /3 gateways agree at height 4676/);
assert.match(formatRow(s.probes[0]), /height 4676 · peers 3 · indexer lag 0 · unsigned/);
assert.match(formatRow(s.probes[1]), /DEGRADED PARITY/);
assert.match(formatRow(s.probes[1]), /witness UNVERIFIED/);

// 2. Same height, different hash => disagreement warning.
s = await probeAll(allUp({ bestHash: 'bb'.repeat(32) }), { subtle: noEd });
assert.equal(s.state, 'disagree');
assert.match(s.warning, /GATEWAYS DISAGREE/);

// 3. Height gap > 5 => disagreement warning.
s = await probeAll(allUp({ height: 4660, indexerHeight: 4660 }), { subtle: noEd });
assert.equal(s.state, 'disagree');
assert.match(s.warning, /height gap 16/);

// 4. Primary down, witnesses up => primary-down warning, rows still listed.
s = await probeAll(mockFetch({
  gateway1: new Error('conn refused'),
  gateway2: { status: status(), witness: witness(GATEWAYS[1]) },
  gateway3: { status: status(), witness: witness(GATEWAYS[2]) },
}), { subtle: noEd });
assert.equal(s.state, 'primary-down');
assert.match(formatRow(s.probes[0]), /UNREACHABLE/);

// 5. Witness with wrong pinned pubkey => that gateway marked not ok.
s = await probeAll(mockFetch({
  gateway1: { status: status() },
  gateway2: { status: status(), witness: witness(GATEWAYS[1], { pubkey: '00'.repeat(32) }) },
  gateway3: { status: status(), witness: witness(GATEWAYS[2]) },
}), { subtle: noEd });
assert.equal(s.probes[1].ok, false);
assert.match(s.probes[1].error, /pubkey not pinned/);
assert.equal(s.state, 'agree'); // gateway1 + gateway3 still cross-check

// 6. All down.
s = await probeAll(mockFetch({}), { subtle: noEd });
assert.equal(s.state, 'down');
assert.match(s.warning, /ALL GATEWAYS UNREACHABLE/);

// 7. Lag is surfaced per gateway (indexer behind tip).
s = await probeAll(allUp({ indexerHeight: 4670, indexerLag: 6 }), { subtle: noEd });
assert.match(formatRow(s.probes[1]), /indexer lag 6/);

console.log('gateway-list mock tests: 7/7 PASS');
