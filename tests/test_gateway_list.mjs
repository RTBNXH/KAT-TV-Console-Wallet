// Offline mock tests for gateway-list.mjs — no network, no keys.
// Run: node tests/test_gateway_list.mjs
import assert from 'node:assert';
import { GATEWAYS, GENESIS, probeAll, formatRow, authorizeValueAction, witnessSignedPayload, evaluatePeerDiversity, BOOTSTRAP_SEEDS, DNS_SEED_PLAN } from '../lib/gateway-list.mjs';

const HASH = 'aa'.repeat(32);
const DIVERSITY_OK = { v: 1, total: 3, inbound: 1, outbound: 2,
  distinctGroups: 3, largestGroup: 1, asnKnown: false, distinctAsns: null,
  seedSources: 1, verdict: 'ok' };
function status(over = {}) {
  return { chain: 'test', genesisHash: GENESIS, height: 4676, bestHash: HASH, peers: 3,
    peerDiversity: { ...DIVERSITY_OK },
    indexerHeight: 4676, indexerLag: 0, inscriptions: 944, ...over };
}
function witness(gw, over = {}) {
  return { chain: 'test', genesisHash: GENESIS, gateway: gw.id,
    pubkey: gw.witnessPubkey, sig: Buffer.alloc(64).toString('base64'),
    height: 4676, bestHash: HASH, sigAlg: 'ed25519-canonical-json',
    observedAt: Math.floor(Date.now()/1000),
    expiresAt: Math.floor(Date.now()/1000) + 120, ...over };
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
s = await probeAll(mockFetch({
  gateway1: { status: status() },
  gateway2: { status: status({ bestHash: 'bb'.repeat(32) }),
    witness: witness(GATEWAYS[1], { bestHash: 'bb'.repeat(32) }) },
  gateway3: { status: status(), witness: witness(GATEWAYS[2]) },
}), { subtle: noEd });
assert.equal(s.state, 'disagree');
assert.match(s.warning, /GATEWAYS DISAGREE/);

// 3. Height gap > 5 => disagreement warning.
s = await probeAll(mockFetch({
  gateway1: { status: status() },
  gateway2: { status: status({ height: 4660, indexerHeight: 4660 }),
    witness: witness(GATEWAYS[1], { height: 4660 }) },
  gateway3: { status: status(), witness: witness(GATEWAYS[2]) },
}), { subtle: noEd });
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


// 8. Value gate: display-agree with UNVERIFIED witnesses must NOT
// authorize a send request (KAT-2026-011/022).
s = await probeAll(allUp(), { subtle: noEd });
assert.equal(s.state, 'agree');
assert.equal(s.valueAuthorized, false);
assert.match(s.valueBlockReason, /witness UNVERIFIED/);

// 9. Malformed status (null height / wrong genesis / bad hash) blocks.
for (const over of [{ height: null }, { height: '4676' },
    { genesisHash: '00'.repeat(32) }, { bestHash: null },
    { bestHash: 'zz' }, { chain: 'main' }]) {
  const m = await probeAll(mockFetch({
    gateway1: { status: status(over) },
    gateway2: { status: status(), witness: witness(GATEWAYS[1]) },
    gateway3: { status: status(), witness: witness(GATEWAYS[2]) },
  }), { subtle: noEd });
  assert.equal(m.probes[0].ok, false, JSON.stringify(over));
  assert.equal(m.valueAuthorized, false, JSON.stringify(over));
}
// Witness malformed expiry / stale / witness!=status blocks + invalidates.
for (const wover of [{ expiresAt: 'soon' }, { observedAt: null },
    { expiresAt: Math.floor(Date.now()/1000) - 1 },
    { observedAt: Math.floor(Date.now()/1000) - 10000,
      expiresAt: Math.floor(Date.now()/1000) + 120 },
    { height: 4675 }, { bestHash: 'bb'.repeat(32) }, { sig: 'AAAA' }]) {
  const m = await probeAll(mockFetch({
    gateway1: { status: status() },
    gateway2: { status: status(), witness: witness(GATEWAYS[1], wover) },
    gateway3: { status: status(), witness: witness(GATEWAYS[2]) },
  }), { subtle: noEd });
  assert.equal(m.valueAuthorized, false, JSON.stringify(wover));
}
// Fetch-fail secondary blocks value even if display cross-checks.
s = await probeAll(mockFetch({
  gateway1: { status: status() },
  gateway2: new Error('down'),
  gateway3: { status: status(), witness: witness(GATEWAYS[2]) },
}), { subtle: noEd });
assert.equal(s.valueAuthorized, false);

// 10. VERIFIED + bound (real Ed25519, test keypairs as pinned keys)
// authorizes; tampered sig, gap-by-1, and stale probe all block.
async function signedGateways(tamper = false, height3 = 4676) {
  const gws = [GATEWAYS[0]];
  const bodies = { gateway1: { status: status() } };
  for (const id of ['gateway2', 'gateway3']) {
    const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const raw = Buffer.from(await crypto.subtle.exportKey('raw', kp.publicKey)).toString('hex');
    const gw = { id, label: id, base: 'https://' + id + '.example', primary: false, witnessPubkey: raw };
    gws.push(gw);
    const h = id === 'gateway3' ? height3 : 4676;
    const w = { chain: 'test', genesisHash: GENESIS, gateway: id, pubkey: raw,
      height: h, bestHash: HASH, sigAlg: 'ed25519-canonical-json',
      observedAt: Math.floor(Date.now()/1000),
      expiresAt: Math.floor(Date.now()/1000) + 120 };
    const sig = Buffer.from(await crypto.subtle.sign({ name: 'Ed25519' },
      kp.privateKey, new TextEncoder().encode(witnessSignedPayload(w))));
    if (tamper && id === 'gateway2') sig[0] ^= 1;
    w.sig = sig.toString('base64');
    bodies[id] = { status: status({ height: h, indexerHeight: h }), witness: w };
  }
  const fetchFn = async (url) => {
    for (const gw of gws) {
      if (url === gw.base + '/status') return { ok: true, json: async () => bodies[gw.id].status };
      if (url === gw.base + '/witness') return { ok: true, json: async () => bodies[gw.id].witness };
    }
    throw new Error('unexpected ' + url);
  };
  return probeAll(fetchFn, { gateways: gws });
}
s = await signedGateways();
assert.equal(s.probes[1].witness.status, 'VERIFIED');
assert.equal(s.valueAuthorized, true, s.valueBlockReason);
assert.equal(authorizeValueAction(s.probes, Date.now() + 60000).allowed, false); // stale
s = await signedGateways(true);
assert.equal(s.probes[1].witness.status, 'INVALID');
assert.equal(s.valueAuthorized, false);
s = await signedGateways(false, 4677); // gap 1, no ancestry proof
assert.equal(s.valueAuthorized, false);

// Phase 2 eclipse gate: single-/16 eclipse + missing diversity block.
const ecl = { ...DIVERSITY_OK, total: 8, inbound: 0, outbound: 8,
  distinctGroups: 1, largestGroup: 8 };
s = await signedGateways();
s.probes[0].peerDiversity = ecl;
s = { ...s, valueAuthorized: authorizeValueAction(s.probes).allowed,
      valueBlockReason: authorizeValueAction(s.probes).reason };
assert.equal(s.valueAuthorized, false);
assert.match(s.valueBlockReason, /peer diversity ECLIPSE-RISK/);
s = await signedGateways();
delete s.probes[1].peerDiversity;
s = { ...s, valueAuthorized: authorizeValueAction(s.probes).allowed,
      valueBlockReason: authorizeValueAction(s.probes).reason };
assert.equal(s.valueAuthorized, false);
assert.match(s.valueBlockReason, /peer diversity UNKNOWN/);
assert.equal(evaluatePeerDiversity(DIVERSITY_OK).verdict, 'ok');
assert.equal(DNS_SEED_PLAN.live, false);
assert.ok(BOOTSTRAP_SEEDS.filter((e) => /gateway[23]\./.test(e.host))
  .every((e) => e.kind !== 'p2p'));

console.log('gateway-list mock tests: 10/10 + eclipse gate PASS');
