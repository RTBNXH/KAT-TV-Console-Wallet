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

export const RULES = { timeoutMs: 3000, maxHeightGap: 5 };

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
  if (!w.sig) return { status: 'INVALID', reason: 'unsigned witness' };
  if (typeof w.expiresAt === 'number' && w.expiresAt < nowSec)
    return { status: 'INVALID', reason: 'witness expired' };
  subtle = subtle || (globalThis.crypto && globalThis.crypto.subtle);
  if (!subtle || typeof subtle.importKey !== 'function')
    return { status: 'UNVERIFIED', reason: 'WebCrypto Ed25519 unavailable' };
  try {
    const key = await subtle.importKey('raw', hexToBytes(gateway.witnessPubkey),
      { name: 'Ed25519' }, false, ['verify']);
    const ok = await subtle.verify({ name: 'Ed25519' }, key, base64ToBytes(w.sig),
      new TextEncoder().encode(witnessSignedPayload(w)));
    return ok ? { status: 'VERIFIED', reason: 'Ed25519 signature valid' }
              : { status: 'INVALID', reason: 'Ed25519 signature invalid' };
  } catch {
    return { status: 'UNVERIFIED', reason: 'WebCrypto Ed25519 unavailable' };
  }
}

async function fetchJson(fetchFn, url, timeoutMs) {
  const signal = (typeof AbortSignal !== 'undefined' && AbortSignal.timeout)
    ? AbortSignal.timeout(timeoutMs) : undefined;
  const r = await fetchFn(url, signal ? { signal } : {});
  if (!r.ok) throw new Error('http ' + r.status);
  return r.json();
}

export function normalizeStatus(gateway, s) {
  const height = s.height != null ? s.height : s.blocks;
  const indexerHeight = s.indexerHeight != null ? s.indexerHeight : null;
  return {
    id: gateway.id, label: gateway.label, base: gateway.base,
    primary: !!gateway.primary, ok: true, chain: s.chain, height,
    bestHash: s.bestHash || s.bestblockhash || null,
    peers: s.peers != null ? s.peers : s.connectionCount,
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
    if (probe.chain !== 'test') { probe.ok = false; probe.error = 'chain not test'; return probe; }
    if (!gateway.witnessPubkey) {
      probe.witness = { status: 'NONE', reason: 'primary has no witness endpoint yet' };
      return probe;
    }
    try {
      const w = await fetchJson(fetchFn, gateway.base + '/witness', timeoutMs);
      probe.witness = await verifyWitness(gateway, w, opts.nowSec, opts.subtle);
      probe.witnessHeight = w.height; probe.witnessHash = w.bestHash;
      if (probe.witness.status === 'INVALID') {
        probe.ok = false; probe.error = 'witness ' + probe.witness.reason;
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

export function crossCheck(probes) {
  const good = probes.filter((p) => p.ok);
  const primary = probes.find((p) => p.primary) || null;
  const state = { probes, primary, state: 'down', crossChecked: false,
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
  return crossCheck(probes);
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
