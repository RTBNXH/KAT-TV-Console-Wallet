// KAT gateway list — display-only cross-check (2026-12-29).
// Adapted from the portal gateway-failover module (KAT-Five-Guardians
// PR #2, commit 221107ca). This module only READS /status and /witness
// from the three testnet gateways and reports height/peers/lag/source
// plus a disagreement warning. It never changes which gateway an app
// uses for pairing, balances, or broadcast, and it holds no keys.
// Primary (AWS) is unsigned; gateway2/3 are RAK Pi witnesses with
// pinned Ed25519 pubkeys and DEGRADED PARITY indexers (441 vs 944
// inscriptions at last check) — labeled, never presented as complete.
// Testnet only — mainnet not live. 1 KAT = 100,000,000 Katoshi
// (display unit only; nothing here touches amounts).

export const GENESIS =
  '00000000099973128de7aa365e79c0ef1493fd8f1e7ece02b0d7e3ed18f4d878';

export const GATEWAYS = [
  { id: 'gateway1', label: 'Gateway 1 · AWS (primary, unsigned)',
    base: 'https://gateway.8ie8ieengine.xyz', primary: true, witnessPubkey: null },
  { id: 'gateway2', label: 'Gateway 2 · RAK Pi (witness, degraded parity)',
    base: 'https://gateway2.8ie8ieengine.xyz', primary: false,
    witnessPubkey: 'de61b69009e0e3f63ff15b90df22b7123809be73f6abbbaa4560f1370a4d8433' },
  { id: 'gateway3', label: 'Gateway 3 · RAK Pi (witness, degraded parity)',
    base: 'https://gateway3.8ie8ieengine.xyz', primary: false,
    witnessPubkey: '2892389f35abb4155dd6484aef5769717d84e735661a14166df53c9520164992' },
];

export const RULES = { timeoutMs: 3000, maxHeightGap: 5,
  maxProbeAgeMs: 15000, witnessMaxAgeSec: 180, witnessClockSkewSec: 60 };
const isHeight = (v) => Number.isSafeInteger(v) && v >= 0;
const isHash = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v);
const normHash = (v) => (isHash(v) ? v.toLowerCase() : null);

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map((k) =>
    JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function base64ToBytes(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

// Signed fields are everything except sig/pubkey/sigAlg, matching the
// RAK gateway witness object: canonical JSON, sorted keys, compact.
export function witnessSignedPayload(w) {
  const copy = {};
  for (const k of Object.keys(w)) {
    if (k !== 'sig' && k !== 'pubkey' && k !== 'sigAlg') copy[k] = w[k];
  }
  return canonicalJson(copy);
}

// {status: VERIFIED|UNVERIFIED|INVALID, reason}. UNVERIFIED means this
// runtime lacks WebCrypto Ed25519 — labeled, never faked.
export async function verifyWitness(gateway, w, nowSec, subtle) {
  nowSec = nowSec || Math.floor(Date.now() / 1000);
  if (!w || typeof w !== 'object') return { status: 'INVALID', reason: 'no witness' };
  if (w.chain !== 'test') return { status: 'INVALID', reason: 'chain not test' };
  if (w.genesisHash !== GENESIS) return { status: 'INVALID', reason: 'genesis mismatch' };
  if (w.gateway !== gateway.id) return { status: 'INVALID', reason: 'gateway name mismatch' };
  if (!gateway.witnessPubkey || w.pubkey !== gateway.witnessPubkey)
    return { status: 'INVALID', reason: 'pubkey not pinned' };
  if (!w.sig || typeof w.sig !== 'string')
    return { status: 'INVALID', reason: 'unsigned witness' };
  if (!isHeight(w.height) || !isHash(w.bestHash))
    return { status: 'INVALID', reason: 'witness height/hash malformed' };
  if (w.sigAlg !== undefined && w.sigAlg !== 'ed25519-canonical-json')
    return { status: 'INVALID', reason: 'witness sigAlg mismatch' };
  if (typeof w.expiresAt !== 'number' || !Number.isFinite(w.expiresAt)
      || typeof w.observedAt !== 'number' || !Number.isFinite(w.observedAt))
    return { status: 'INVALID', reason: 'witness expiry/observed malformed' };
  if (w.expiresAt <= nowSec) return { status: 'INVALID', reason: 'witness expired' };
  if (w.observedAt > nowSec + RULES.witnessClockSkewSec
      || nowSec - w.observedAt > RULES.witnessMaxAgeSec
      || w.expiresAt - w.observedAt > RULES.witnessMaxAgeSec + RULES.witnessClockSkewSec)
    return { status: 'INVALID', reason: 'witness stale' };
  let sigBytes;
  try { sigBytes = base64ToBytes(w.sig); } catch {
    return { status: 'INVALID', reason: 'witness sig malformed' }; }
  if (sigBytes.length !== 64)
    return { status: 'INVALID', reason: 'witness sig malformed' };
  subtle = subtle || (globalThis.crypto && globalThis.crypto.subtle);
  if (!subtle || typeof subtle.importKey !== 'function')
    return { status: 'UNVERIFIED', reason: 'WebCrypto Ed25519 unavailable' };
  let key;
  try {
    key = await subtle.importKey('raw', hexToBytes(gateway.witnessPubkey),
      { name: 'Ed25519' }, false, ['verify']);
  } catch {
    return { status: 'UNVERIFIED', reason: 'WebCrypto Ed25519 unavailable' };
  }
  try {
    const ok = await subtle.verify({ name: 'Ed25519' }, key, sigBytes,
      new TextEncoder().encode(witnessSignedPayload(w)));
    return ok ? { status: 'VERIFIED', reason: 'Ed25519 signature valid' }
              : { status: 'INVALID', reason: 'Ed25519 signature invalid' };
  } catch {
    return { status: 'INVALID', reason: 'Ed25519 signature invalid' };
  }
}

async function fetchJson(fetchFn, url, timeoutMs) {
  const signal = (typeof AbortSignal !== 'undefined' && AbortSignal.timeout)
    ? AbortSignal.timeout(timeoutMs) : undefined;
  const r = await fetchFn(url, signal ? { signal } : {});
  if (!r.ok) throw new Error('http ' + r.status);
  return r.json();
}

/* Phase 2 Sybil/eclipse (KAT-2026-002/028): peer COUNT alone passed
   simulated eclipses. Gateways report peerDiversity from katd
   getpeerinfo; the verdict is recomputed here from the numbers (a
   supplied verdict string is never trusted). Missing/malformed =
   UNKNOWN and blocks value actions exactly like eclipse-risk.
   seedSources is honest: 1 public P2P seed today (AWS anchor;
   gateway2/3 are HTTP witnesses, NOT P2P seeds). */
export const BOOTSTRAP_SEEDS = [
  { kind: 'p2p', host: 'testnet-seed.8ie8ieengine.xyz', port: 19333,
    role: 'public seed (AWS anchor)', public: true },
  { kind: 'p2p', host: '3.143.3.104', port: 19333,
    role: 'same anchor, IP fallback — not a second seed', public: true },
  { kind: 'http-witness', host: 'gateway.8ie8ieengine.xyz',
    role: 'gateway1 HTTP primary (unsigned)', public: true },
  { kind: 'http-witness', host: 'gateway2.8ie8ieengine.xyz',
    role: 'gateway2 HTTP witness (RAK Node1) — NOT a P2P seed', public: true },
  { kind: 'http-witness', host: 'gateway3.8ie8ieengine.xyz',
    role: 'gateway3 HTTP witness (RAK Node2) — NOT a P2P seed', public: true },
  { kind: 'p2p-lan', host: '192.168.1.160', port: 19333,
    role: 'RAK Node1 P2P (LAN only)', public: false },
  { kind: 'p2p-lan', host: '192.168.1.223', port: 19333,
    role: 'RAK Node2 P2P (LAN only)', public: false }
];
/* DNS seed stub — NOT live. seed.8ie8ieengine.xyz does not exist;
   keep dnsseed=0 until Ivan creates it over >=2 public P2P seeds in
   distinct failure domains with a fresh crawler. */
export const DNS_SEED_PLAN = { host: 'seed.8ie8ieengine.xyz', live: false };

export function evaluatePeerDiversity(d) {
  var unknown = function (r) { return { verdict: 'unknown', reasons: [r] }; };
  if (!d || typeof d !== 'object' || Array.isArray(d))
    return unknown('peer diversity missing (gateway pre-v2.2?)');
  var fields = ['total', 'inbound', 'outbound', 'distinctGroups',
    'largestGroup', 'seedSources'];
  for (var i = 0; i < fields.length; i++) {
    var v = d[fields[i]];
    if (!Number.isSafeInteger(v) || v < 0)
      return unknown('peer diversity field ' + fields[i] + ' missing/malformed');
  }
  if (d.inbound + d.outbound !== d.total || d.distinctGroups > d.total ||
      d.largestGroup > d.total ||
      (d.total > 0 && (d.distinctGroups === 0 || d.largestGroup === 0)))
    return unknown('peer diversity fields inconsistent');
  var asnKnown = d.asnKnown === true;
  if (asnKnown && (!Number.isSafeInteger(d.distinctAsns) ||
      d.distinctAsns < 0 || d.distinctAsns > d.total))
    return unknown('peer diversity ASN fields inconsistent');
  var reasons = [];
  if (d.total < 2)
    reasons.push('only ' + d.total + ' peer(s) — eclipse/partition risk');
  if (d.distinctGroups < 2)
    reasons.push('all peers in one netgroup (/16) — Sybil eclipse risk');
  if (d.outbound < 1 && !(d.inbound >= 3 && d.distinctGroups >= 3))
    reasons.push('no outbound peer and not a diverse seed (inbound ' +
      d.inbound + ', netgroups ' + d.distinctGroups + ')');
  if (d.total >= 4 && d.largestGroup * 4 > d.total * 3)
    reasons.push('one netgroup holds ' + d.largestGroup + '/' + d.total +
      ' peers (>75%)');
  if (asnKnown && d.distinctAsns < 2)
    reasons.push('all peers in one ASN — Sybil eclipse risk');
  if (reasons.length) return { verdict: 'eclipse-risk', reasons: reasons };
  var warnings = [];
  if (!asnKnown)
    warnings.push('ASN diversity unverified (no asmap) — netgroup check only');
  if (d.seedSources < 2)
    warnings.push('single public P2P seed source — bootstrap single ' +
      'point of failure (KAT-2026-056)');
  return { verdict: 'ok', reasons: warnings };
}

export function normalizeStatus(gateway, s) {
  if (!s || typeof s !== 'object') s = {};
  const height = isHeight(s.height) ? s.height
    : (s.height == null && isHeight(s.blocks) ? s.blocks : null);
  const indexerHeight = isHeight(s.indexerHeight) ? s.indexerHeight : null;
  const bestHash = normHash(s.bestHash) || normHash(s.bestblockhash);
  const genesisHash = normHash(s.genesisHash);
  const malformed = height === null || !bestHash || s.chain !== 'test'
    || genesisHash !== GENESIS
    || (s.peers != null && !isHeight(s.peers))
    || (s.indexerHeight != null && !isHeight(s.indexerHeight))
    || (s.indexerLag != null && !isHeight(s.indexerLag));
  return {
    id: gateway.id, label: gateway.label, base: gateway.base,
    primary: !!gateway.primary, ok: !malformed, chain: s.chain, height,
    bestHash, genesisHash,
    error: malformed ? 'status malformed (chain/genesis/height/hash)' : undefined,
    peers: s.peers != null ? s.peers : s.connectionCount,
    peerDiversity: (s.peerDiversity && typeof s.peerDiversity === 'object'
      && !Array.isArray(s.peerDiversity)) ? s.peerDiversity : null,
    indexerHeight,
    indexerLag: s.indexerLag != null ? s.indexerLag
      : (indexerHeight != null && height != null ? height - indexerHeight : null),
    inscriptions: s.inscriptions != null ? s.inscriptions : s.inscriptionCount,
    source: gateway.primary ? 'gateway1 (primary, unsigned)'
      : gateway.id + ' — DEGRADED PARITY (partial indexer, not complete)',
  };
}

export async function probeGateway(gateway, fetchFn, opts = {}) {
  const timeoutMs = opts.timeoutMs || RULES.timeoutMs;
  try {
    const s = await fetchJson(fetchFn, gateway.base + '/status', timeoutMs);
    const probe = normalizeStatus(gateway, s);
    probe.probedAt = Date.now();
    if (!probe.ok) return probe;
    if (!gateway.witnessPubkey) {
      probe.witness = { status: 'NONE', reason: 'primary has no witness endpoint yet' };
      return probe;
    }
    try {
      const w = await fetchJson(fetchFn, gateway.base + '/witness', timeoutMs);
      probe.witness = await verifyWitness(gateway, w, opts.nowSec, opts.subtle);
      probe.witnessHeight = isHeight(w.height) ? w.height : null;
      probe.witnessHash = normHash(w.bestHash);
      probe.witnessExpiresAt = w.expiresAt; probe.witnessObservedAt = w.observedAt;
      if (probe.witness.status === 'INVALID') {
        probe.ok = false; probe.error = 'witness ' + probe.witness.reason;
      } else if (probe.witnessHeight !== probe.height
          || probe.witnessHash !== probe.bestHash) {
        // Witness must bind to THIS gateway's status, not merely exist.
        probe.witness = { status: 'INVALID', reason: 'witness != status' };
        probe.ok = false; probe.error = 'witness != status';
      }
    } catch (e) {
      probe.witness = { status: 'UNVERIFIED', reason: 'witness fetch failed: ' + e.message };
    }
    return probe;
  } catch (e) {
    return { id: gateway.id, label: gateway.label, base: gateway.base,
      primary: !!gateway.primary, ok: false, error: String((e && e.message) || e),
      source: gateway.id + ' unreachable' };
  }
}


// Value gate (KAT-2026-011/022): buy/broadcast/send-request may proceed
// ONLY on a fresh probe where primary + BOTH secondaries answer with
// strict chain/genesis/height/hash, both witnesses VERIFIED and bound
// exactly to their status AND to the primary height/hash. UNVERIFIED,
// fetch-fail, stale, malformed, disagreement, or a height gap (no
// ancestry proof is available, so exact equality is required) all
// block. Display agreement alone never authorizes value.
export function authorizeValueAction(probes, nowMs = Date.now()) {
  const block = (reason) => ({ allowed: false, reason });
  if (!Array.isArray(probes) || probes.length !== GATEWAYS.length)
    return block('gateway probe incomplete');
  const primary = probes.find((p) => p.primary);
  const secondaries = probes.filter((p) => !p.primary);
  if (!primary || secondaries.length !== 2) return block('gateway probe incomplete');
  for (const p of probes) {
    if (!p.ok) return block(p.id + ' unreachable/malformed: ' + (p.error || 'error'));
    if (p.chain !== 'test' || p.genesisHash !== GENESIS
        || !isHeight(p.height) || !isHash(p.bestHash))
      return block(p.id + ' status malformed');
    if (typeof p.probedAt !== 'number' || nowMs - p.probedAt > RULES.maxProbeAgeMs
        || p.probedAt > nowMs + 5000)
      return block(p.id + ' probe stale — re-probe required');
    if (p.height !== primary.height || p.bestHash !== primary.bestHash)
      return block('gateways disagree (height/hash != primary)');
  }
  for (const p of secondaries) {
    if (!p.witness || p.witness.status !== 'VERIFIED')
      return block(p.id + ' witness ' + (p.witness ? p.witness.status : 'UNVERIFIED')
        + ' — value actions blocked');
    if (p.witnessHeight !== primary.height || p.witnessHash !== primary.bestHash)
      return block(p.id + ' witness not bound to primary');
    if (typeof p.witnessExpiresAt !== 'number'
        || p.witnessExpiresAt * 1000 <= nowMs)
      return block(p.id + ' witness expired');
  }
  // Phase 2 eclipse gate (fail-closed): peer diversity ok on every
  // gateway node; UNKNOWN (pre-v2.2) blocks like eclipse-risk.
  for (const p of probes) {
    const div = evaluatePeerDiversity(p.peerDiversity);
    if (div.verdict !== 'ok')
      return block(p.id + ' peer diversity ' + div.verdict.toUpperCase()
        + ' — eclipse check failed: ' + div.reasons.join('; '));
  }
  return { allowed: true, reason: 'primary + both witnesses VERIFIED and bound at height '
    + primary.height };
}

export function crossCheck(probes, nowMs = Date.now()) {
  const good = probes.filter((p) => p.ok);
  const primary = probes.find((p) => p.primary) || null;
  const gate = authorizeValueAction(probes, nowMs);
  const state = { probes, primary, state: 'down', crossChecked: false,
    valueAuthorized: gate.allowed, valueBlockReason: gate.allowed ? null : gate.reason,
    warning: 'ALL GATEWAYS UNREACHABLE — showing no live chain data' };
  if (!good.length) return state;

  const heights = good.map((p) => p.height).filter((h) => h != null);
  const gap = heights.length ? Math.max(...heights) - Math.min(...heights) : 0;
  let sameHeightConflict = false;
  for (const a of good) for (const b of good) {
    if (a.height != null && a.height === b.height && a.bestHash && b.bestHash &&
        a.bestHash !== b.bestHash) sameHeightConflict = true;
  }
  if (sameHeightConflict || gap > RULES.maxHeightGap) {
    state.state = 'disagree';
    state.warning = '⚠ GATEWAYS DISAGREE — ' + (sameHeightConflict
      ? 'different best hash at the same height'
      : 'height gap ' + gap + ' > ' + RULES.maxHeightGap) +
      '. Treat displayed data as unverified.';
    return state;
  }

  const secondaries = good.filter((p) => !p.primary);
  state.crossChecked = !!(primary && primary.ok && secondaries.length);
  if (!primary || !primary.ok) {
    state.state = 'primary-down';
    state.warning = '⚠ PRIMARY GATEWAY DOWN — list is read-only cross-check ' +
      'from RAK witnesses (DEGRADED PARITY). Pairing/balance source unchanged.';
    return state;
  }
  if (!state.crossChecked) {
    state.state = 'single-source';
    state.warning = '⚠ SINGLE GATEWAY — not cross-checked; no RAK witness answered.';
    return state;
  }
  state.state = 'agree';
  const verified = secondaries.some((p) => p.witness && p.witness.status === 'VERIFIED');
  state.warning = null;
  state.summary = good.length + ' gateways agree at height ' + primary.height +
    (verified ? ' (witness VERIFIED)' : ' (witness UNVERIFIED in this browser)');
  return state;
}

export async function probeAll(fetchFn, opts = {}) {
  const list = opts.gateways || GATEWAYS;
  const probes = await Promise.all(list.map((g) => probeGateway(g, fetchFn, opts)));
  return crossCheck(probes, opts.nowMs);
}

// One plain-text row per gateway, for a Node/Settings list. Display only.
export function formatRow(p) {
  if (!p.ok) return p.label + ': UNREACHABLE (' + (p.error || 'error') + ')';
  const lag = p.indexerLag != null ? p.indexerLag : '—';
  const wit = p.primary ? 'unsigned'
    : 'witness ' + (p.witness ? p.witness.status : 'UNVERIFIED');
  return p.label + ': height ' + (p.height ?? '—') +
    ' · peers ' + (p.peers ?? '—') + ' · indexer lag ' + lag +
    ' · ' + wit + ' · source ' + p.source;
}
