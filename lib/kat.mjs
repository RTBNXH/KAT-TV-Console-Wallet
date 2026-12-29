// KAT testnet wallet/tx library — clean-room implementation of public
// standards (BIP39/32/86/340/341/342) matching the packet formats and
// fee model documented in the KAT automation packet spec
// (read from RTBNXH/KAT-Five-Guardians src as text; no repo code imported
// or executed — see README "Provenance").
// Testnet only: HRP tkat, chainId kat-testnet. Zero npm dependencies.
import { WORDS } from './words.js';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();

// ---------- secp256k1 ----------
const P = (1n << 256n) - (1n << 32n) - 977n;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = {
  x: 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  y: 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
};
const mod = (a, m = P) => ((a % m) + m) % m;
function modInv(a, m = P) {
  let [or, r] = [mod(a, m), m], [os, s] = [1n, 0n];
  while (r) { const q = or / r; [or, r] = [r, or - q * r]; [os, s] = [s, os - q * s]; }
  return mod(os, m);
}
function pointAdd(a, b) {
  if (!a) return b; if (!b) return a;
  if (a.x === b.x && mod(a.y + b.y) === 0n) return null;
  const lam = a.x === b.x && a.y === b.y
    ? mod(3n * a.x * a.x * modInv(2n * a.y))
    : mod((b.y - a.y) * modInv(b.x - a.x));
  const x = mod(lam * lam - a.x - b.x);
  return { x, y: mod(lam * (a.x - x) - a.y) };
}
function pointMul(k, point = G) {
  let r = null, a = point; k = mod(k, N);
  while (k) { if (k & 1n) r = pointAdd(r, a); a = pointAdd(a, a); k >>= 1n; }
  return r;
}
const bytesToBig = (b) => BigInt('0x' + ([...b].map((x) => x.toString(16).padStart(2, '0')).join('') || '0'));
function bigToBytes(v, len = 32) {
  const out = new Uint8Array(len);
  for (let i = len - 1; i >= 0; i--) { out[i] = Number(v & 255n); v >>= 8n; }
  return out;
}
export const hexOf = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export const bytesOfHex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
async function sha256(bytes) { return new Uint8Array(await subtle.digest('SHA-256', bytes)); }
async function taggedHash(tag, data) {
  const th = await sha256(enc.encode(tag));
  const msg = new Uint8Array(th.length * 2 + data.length);
  msg.set(th); msg.set(th, th.length); msg.set(data, th.length * 2);
  const out = await sha256(msg); th.fill(0); msg.fill(0); return out;
}
function liftX(x) {
  if (x >= P) return null;
  const y2 = mod(x * x * x + 7n);
  let y = 1n, base = y2, exp = (P + 1n) / 4n;
  while (exp) { if (exp & 1n) y = mod(y * base); base = mod(base * base); exp >>= 1n; }
  if (mod(y * y) !== y2) return null;
  return { x, y: (y & 1n) ? P - y : y };
}
export async function verifySchnorr(xonly, msg32, sig) {
  try {
    const pt = liftX(bytesToBig(xonly)); if (!pt) return false;
    const r = bytesToBig(sig.slice(0, 32)), s = bytesToBig(sig.slice(32));
    if (r >= P || s >= N) return false;
    const eBytes = await taggedHash('BIP0340/challenge',
      new Uint8Array([...sig.slice(0, 32), ...xonly, ...msg32]));
    const e = mod(bytesToBig(eBytes), N); eBytes.fill(0);
    const R = pointAdd(pointMul(s), pointMul(mod(N - e, N), pt));
    return !!R && (R.y & 1n) === 0n && R.x === r;
  } catch { return false; }
}
async function schnorrSign(priv, outputKey, msg32) {
  const d = bytesToBig(priv);
  const aux = crypto.getRandomValues(new Uint8Array(32));
  const auxHash = await taggedHash('BIP0340/aux', aux); aux.fill(0);
  const t = bigToBytes(d ^ bytesToBig(auxHash)); auxHash.fill(0);
  const rand = await taggedHash('BIP0340/nonce', new Uint8Array([...t, ...outputKey, ...msg32]));
  t.fill(0);
  let k = mod(bytesToBig(rand), N); rand.fill(0);
  if (k === 0n) throw new Error('SCHNORR_NONCE_FAIL');
  const R = pointMul(k);
  if (R.y & 1n) k = N - k;
  const eBytes = await taggedHash('BIP0340/challenge',
    new Uint8Array([...bigToBytes(R.x), ...outputKey, ...msg32]));
  const e = mod(bytesToBig(eBytes), N); eBytes.fill(0);
  const sig = new Uint8Array([...bigToBytes(R.x), ...bigToBytes(mod(k + e * d, N))]);
  if (!(await verifySchnorr(outputKey, msg32, sig))) throw new Error('SCHNORR_SELF_VERIFY_FAIL');
  return sig;
}

// ---------- bech32m taproot ----------
const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Polymod(values) {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= gen[i];
  }
  return chk;
}
function hrpExpand(hrp) {
  const out = [];
  for (const c of hrp) out.push(c.charCodeAt(0) >> 5);
  out.push(0);
  for (const c of hrp) out.push(c.charCodeAt(0) & 31);
  return out;
}
function convertBits(data, from, to, pad = true) {
  let acc = 0, bits = 0; const out = [], max = (1 << to) - 1;
  for (const v of data) {
    acc = (acc << from) | v; bits += from;
    while (bits >= to) { bits -= to; out.push((acc >> bits) & max); }
  }
  if (pad && bits) out.push((acc << (to - bits)) & max);
  return out;
}
export function encodeTaproot(outputKey, hrp = 'tkat') {
  const data = [1, ...convertBits(outputKey, 8, 5)];
  const pm = bech32Polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 0x2bc830a3;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (pm >> (5 * (5 - i))) & 31);
  return hrp + '1' + [...data, ...checksum].map((v) => BECH32[v]).join('');
}
export function decodeTaproot(address, hrp = 'tkat') {
  if (typeof address !== 'string' || address.length !== hrp.length + 60
      || !address.startsWith(hrp + '1p')) return null;
  const data = [];
  for (const c of address.slice(hrp.length + 1)) {
    const v = BECH32.indexOf(c);
    if (v < 0) return null;
    data.push(v);
  }
  if (data[0] !== 1) return null;
  if (bech32Polymod([...hrpExpand(hrp), ...data]) !== 0x2bc830a3) return null;
  const payload = data.slice(1, -6);
  let acc = 0, bits = 0; const program = [];
  for (const v of payload) {
    acc = (acc << 5) | v; bits += 5;
    while (bits >= 8) { bits -= 8; program.push((acc >> bits) & 0xff); }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & 0xff) !== 0) return null;
  return program.length === 32 ? new Uint8Array(program) : null;
}

// ---------- BIP39 ----------
// WORDS imported from ./words.js (BIP39 English, 2048)
if (WORDS.length !== 2048) throw new Error('BIP39_WORDLIST_BAD');
const WORD_INDEX = new Map(WORDS.map((w, i) => [w, i]));
export const normalizeMnemonic = (m) => String(m || '').normalize('NFKD')
  .toLowerCase().replace(/[#]?\d+\s*[.):\-]\s*/g, ' ')
  .replace(/[,;|/]+/g, ' ').replace(/[^a-z\s]/g, ' ')
  .trim().replace(/\s+/g, ' ');
export async function generateMnemonic(strength = 128) {
  if (![128, 256].includes(strength)) throw new Error('BAD_ENTROPY_STRENGTH');
  const entropy = crypto.getRandomValues(new Uint8Array(strength / 8));
  const hash = await sha256(entropy); const bits = [];
  for (const b of entropy) for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  for (let i = 0; i < strength / 32; i++) bits.push((hash[0] >> (7 - i)) & 1);
  const words = [];
  for (let i = 0; i < bits.length; i += 11) {
    let idx = 0; for (let j = 0; j < 11; j++) idx = (idx << 1) | bits[i + j];
    words.push(WORDS[idx]);
  }
  entropy.fill(0); hash.fill(0);
  return words.join(' ');
}
export async function validateMnemonic(mnemonic) {
  const words = normalizeMnemonic(mnemonic).split(' ').filter(Boolean);
  if (![12, 15, 18, 21, 24].includes(words.length)) return false;
  const bits = [];
  for (const w of words) {
    const idx = WORD_INDEX.get(w); if (idx === undefined) return false;
    for (let i = 10; i >= 0; i--) bits.push((idx >> i) & 1);
  }
  const entropyBits = bits.length * 32 / 33;
  const entropy = new Uint8Array(entropyBits / 8);
  for (let i = 0; i < entropyBits; i++) if (bits[i]) entropy[i >> 3] |= 1 << (7 - (i & 7));
  const hash = await sha256(entropy); let ok = true;
  for (let i = 0; i < bits.length - entropyBits; i++) {
    if (bits[entropyBits + i] !== ((hash[0] >> (7 - i)) & 1)) ok = false;
  }
  entropy.fill(0); hash.fill(0); return ok;
}

// ---------- BIP32 / BIP86 signer ----------
export const KAT_TESTNET_COIN_TYPE = 1;
export const KAT_LEGACY_COIN_TYPE = 3001;
export async function createSignerFromPrivateKey(privBytes, meta = {}) {
  let priv = new Uint8Array(privBytes);
  let d = mod(bytesToBig(priv), N);
  if (d === 0n) { priv.fill(0); throw new Error('WALLET_KEY_FAIL'); }
  const internal = pointMul(d);
  const xonly = bigToBytes(internal.x);
  const tweak = await taggedHash('TapTweak', xonly);
  const d0 = (internal.y & 1n) === 0n ? d : N - d;
  let tweaked = bigToBytes(mod(d0 + bytesToBig(tweak), N));
  tweak.fill(0); priv.fill(0); d = 0n;
  const outputPoint = pointMul(bytesToBig(tweaked));
  if (outputPoint.y & 1n) tweaked = bigToBytes(N - bytesToBig(tweaked));
  const outputKey = bigToBytes(outputPoint.x);
  const address = encodeTaproot(outputKey, 'tkat');
  let destroyed = false;
  const internalPriv = bigToBytes(d0);
  return Object.freeze({
    address, network: 'katTest',
    coinType: meta.coinType ?? null,
    derivationPath: meta.coinType ? `m/86'/${meta.coinType}'/0'/0/0` : null,
    legacy: meta.coinType === KAT_LEGACY_COIN_TYPE,
    internalKeyHex: hexOf(xonly), outputKeyHex: hexOf(outputKey),
    signSchnorr: async (msg32) => {
      if (destroyed) throw new Error('WALLET_DESTROYED');
      if (!(msg32 instanceof Uint8Array) || msg32.length !== 32) throw new Error('BAD_SIGHASH');
      return hexOf(await schnorrSign(tweaked, outputKey, msg32));
    },
    signSchnorrInternal: async (msg32) => {
      if (destroyed) throw new Error('WALLET_DESTROYED');
      if (!(msg32 instanceof Uint8Array) || msg32.length !== 32) throw new Error('BAD_SIGHASH');
      return hexOf(await schnorrSign(internalPriv, xonly, msg32));
    },
    destroy: () => { destroyed = true; tweaked.fill(0); internalPriv.fill(0); },
  });
}
async function hmacSha512(key, data) {
  const k = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  return new Uint8Array(await subtle.sign('HMAC', k, data));
}
async function ckdPriv(node, index) {
  const data = new Uint8Array(37);
  if (index >= 0x80000000) data.set(node.priv, 1);
  else {
    const pt = pointMul(bytesToBig(node.priv));
    data[0] = (pt.y & 1n) ? 3 : 2; data.set(bigToBytes(pt.x), 1);
  }
  new DataView(data.buffer).setUint32(33, index >>> 0, false);
  const I = await hmacSha512(node.chain, data);
  const child = (bytesToBig(I.slice(0, 32)) + bytesToBig(node.priv)) % N;
  if (child === 0n) throw new Error('BIP32_INVALID_CHILD');
  const out = { priv: bigToBytes(child), chain: I.slice(32) };
  I.fill(0); data.fill(0); return out;
}
export async function createSignerFromMnemonic(mnemonic, passphrase = '', coinType = KAT_TESTNET_COIN_TYPE) {
  if (![KAT_TESTNET_COIN_TYPE, KAT_LEGACY_COIN_TYPE].includes(coinType)) throw new Error('BAD_COIN_TYPE');
  const phrase = normalizeMnemonic(mnemonic);
  if (!(await validateMnemonic(phrase))) throw new Error('INVALID_MNEMONIC');
  const key = await subtle.importKey('raw', enc.encode(phrase), 'PBKDF2', false, ['deriveBits']);
  const seed = new Uint8Array(await subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-512',
      salt: enc.encode('mnemonic' + String(passphrase || '').normalize('NFKD')),
      iterations: 2048 }, key, 512));
  let node = null;
  try {
    const I = await hmacSha512(enc.encode('Bitcoin seed'), seed);
    node = { priv: I.slice(0, 32), chain: I.slice(32) }; I.fill(0);
    for (const idx of [86 + 0x80000000, coinType + 0x80000000, 0x80000000, 0, 0]) {
      const next = await ckdPriv(node, idx);
      node.priv.fill(0); node.chain.fill(0); node = next;
    }
    return await createSignerFromPrivateKey(node.priv, { coinType });
  } finally {
    seed.fill(0);
    if (node) { node.priv.fill(0); node.chain.fill(0); }
  }
}

// ---------- vault (format-compatible with portal web vault) ----------
// Blob: {v:1,kdf:'PBKDF2-HMAC-SHA256',iterations,salt,iv,data} base64,
// AES-256-GCM, AAD 'kat-web-wallet-v1'. Material JSON e.g.
// {kind:'bip39',mnemonic,coinType} | {kind:'privkey',privHex} |
// {kind:'agent-swarm-v1',agents:[{agentId,mnemonic,address}]}.
const b64Of = (b) => Buffer.from(b).toString('base64');
const unb64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));
async function vaultKey(password, salt, iterations) {
  const base = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptVault(password, material) {
  if (typeof password !== 'string' || password.length < 8) throw new Error('VAULT_PASSWORD_TOO_SHORT');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iterations = 600000;
  const key = await vaultKey(password, salt, iterations);
  const data = new Uint8Array(await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode('kat-web-wallet-v1') },
    key, enc.encode(JSON.stringify(material))));
  return { v: 1, kdf: 'PBKDF2-HMAC-SHA256', iterations, salt: b64Of(salt), iv: b64Of(iv), data: b64Of(data) };
}
export async function decryptVault(password, blob) {
  if (!blob || blob.v !== 1 || blob.kdf !== 'PBKDF2-HMAC-SHA256'
      || !Number.isInteger(blob.iterations)
      || blob.iterations < 100000 || blob.iterations > 2000000) throw new Error('VAULT_BAD_FORMAT');
  try {
    const key = await vaultKey(password, unb64(blob.salt), blob.iterations);
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(blob.iv), additionalData: enc.encode('kat-web-wallet-v1') },
      key, unb64(blob.data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { throw new Error('VAULT_UNLOCK_FAILED'); }
}

// ---------- tx serialization helpers ----------
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const u32le = (n) => new Uint8Array([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff]);
const u64le = (n) => {
  const b = new Uint8Array(8); let v = BigInt(n);
  for (let i = 0; i < 8; i++) { b[i] = Number(v & 0xffn); v >>= 8n; }
  return b;
};
const varint = (n) => n < 0xfd ? new Uint8Array([n])
  : n <= 0xffff ? concat(new Uint8Array([0xfd]), u32le(n).slice(0, 2))
  : concat(new Uint8Array([0xfe]), u32le(n));
const varBytes = (b) => concat(varint(b.length), b);
const p2trScript = (address) => {
  const program = decodeTaproot(address, 'tkat');
  if (!program) throw new Error('BAD_OUTPUT_ADDRESS ' + address);
  return concat(new Uint8Array([0x51, 0x20]), program);
};

async function tapSighashes({ inputs, outputs, outputScripts, inputScripts, sighashType = 0, leafHash = null }) {
  const prevouts = concat(...inputs.map((i) => concat(bytesOfHex(i.txid).reverse(), u32le(i.vout))));
  const amounts = concat(...inputs.map((i) => u64le(i.amountSat)));
  const scripts = concat(...inputScripts.map(varBytes));
  const sequences = concat(...inputs.map(() => u32le(0xfffffffd)));
  const outs = concat(...outputs.map((o, n) => concat(u64le(o.amountSat), varBytes(outputScripts[n]))));
  const [shaPrevouts, shaAmounts, shaScripts, shaSeq, shaOutputs] =
    await Promise.all([prevouts, amounts, scripts, sequences, outs].map(sha256));
  const hashes = [];
  for (let index = 0; index < inputs.length; index++) {
    const msg = leafHash
      ? concat(new Uint8Array([0x00, sighashType]), u32le(2), u32le(0),
          shaPrevouts, shaAmounts, shaScripts, shaSeq, shaOutputs,
          new Uint8Array([0x02]), u32le(0), leafHash,
          new Uint8Array([0x00]), u32le(0xffffffff))
      : concat(new Uint8Array([0x00, sighashType]), u32le(2), u32le(0),
          shaPrevouts, shaAmounts, shaScripts, shaSeq, shaOutputs,
          new Uint8Array([0x00]), u32le(index));
    hashes.push(await taggedHash('TapSighash', msg));
  }
  return hashes;
}
function serializeTx(inputs, outputs, outputScripts, witnesses) {
  const unsigned = concat(u32le(2), varint(inputs.length),
    ...inputs.map((i) => concat(bytesOfHex(i.txid).reverse(), u32le(i.vout),
      new Uint8Array([0x00]), u32le(0xfffffffd))),
    varint(outputs.length),
    ...outputs.map((o, n) => concat(u64le(o.amountSat), varBytes(outputScripts[n]))),
    u32le(0));
  const tx = concat(u32le(2), new Uint8Array([0x00, 0x01]), unsigned.slice(4, -4),
    ...witnesses, u32le(0));
  return { unsigned, tx };
}
async function txidOf(unsigned) {
  return hexOf((await sha256(await sha256(unsigned))).reverse());
}

// Transfer packet v3: {version:3,chainId:'kat-testnet',feeSat,
//   transfer:{destination,amountSat},inputs:[{txid,vout,amountSat}],
//   outputs:[{address,amountSat,role?}]}
export async function signTransfer(packet, signer) {
  if (!packet || packet.version !== 3 || packet.chainId !== 'kat-testnet' || !packet.transfer) {
    throw new Error('BAD_TRANSFER_PACKET');
  }
  const inSum = packet.inputs.reduce((s, i) => s + i.amountSat, 0);
  const outSum = packet.outputs.reduce((s, o) => s + o.amountSat, 0);
  if (inSum - outSum !== packet.feeSat) throw new Error('TRANSFER_FEE_MISMATCH');
  const outputScripts = packet.outputs.map((o) => p2trScript(o.address));
  const signerScript = p2trScript(signer.address);
  const sighashes = await tapSighashes({
    inputs: packet.inputs, outputs: packet.outputs, outputScripts,
    inputScripts: packet.inputs.map(() => signerScript),
  });
  const witnesses = [];
  for (const h of sighashes) {
    const sigHex = await signer.signSchnorr(h);
    witnesses.push(concat(new Uint8Array([0x01]), varBytes(bytesOfHex(sigHex))));
  }
  const { unsigned, tx } = serializeTx(packet.inputs, packet.outputs, outputScripts, witnesses);
  return Object.freeze({
    txHex: hexOf(tx), txid: await txidOf(unsigned), chainId: 'kat-testnet',
    testnetOnly: true, phase: 'transfer', feeSat: packet.feeSat,
    vsize: Math.ceil((unsigned.length * 3 + tx.length) / 4),
  });
}

// ---------- Forge inscribe (packet v2 commit/reveal) ----------
export const FORGE_FEE_RECIPIENT = 'tkat1p7tcc4f0hgaxnta4c2lhmp44azwjerzcu9cnmzyxu0cmedwgcv7qqsmnajj';
export const FORGE_POSTAGE_SAT = 330;
export const FORGE_SERVICE_SAT_PER_BYTE = 5000; // 0.05 KAT/KB
const pushData = (b) => b.length < 76
  ? concat(new Uint8Array([b.length]), b)
  : b.length <= 255 ? concat(new Uint8Array([76, b.length]), b)
  : concat(new Uint8Array([77, b.length & 255, b.length >> 8]), b);
function inscriptionScript(internalKeyHex, contentType, payload) {
  const parts = [pushData(bytesOfHex(internalKeyHex)),
    new Uint8Array([0xac, 0x00, 0x63]),
    pushData(enc.encode('ord')),
    new Uint8Array([0x51]), pushData(enc.encode(contentType)),
    new Uint8Array([0x00])];
  for (let i = 0; i < payload.length; i += 520) parts.push(pushData(payload.slice(i, i + 520)));
  if (!payload.length) parts.push(new Uint8Array([0x00]));
  parts.push(new Uint8Array([0x68]));
  return concat(...parts);
}
export async function deriveCommit(signer, contentType, payload) {
  const script = inscriptionScript(signer.internalKeyHex, contentType, payload);
  const leafHash = await taggedHash('TapLeaf', concat(new Uint8Array([0xc0]), varBytes(script)));
  const tweak = await taggedHash('TapTweak', concat(bytesOfHex(signer.internalKeyHex), leafHash));
  const internal = liftX(bytesToBig(bytesOfHex(signer.internalKeyHex)));
  const q = pointAdd(internal, pointMul(bytesToBig(tweak)));
  tweak.fill(0);
  if (!q) throw new Error('BAD_TAPROOT_TWEAK');
  const outputKey = bigToBytes(q.x);
  return {
    script, leafHash, outputKey,
    address: encodeTaproot(outputKey, 'tkat'),
    scriptPubKey: concat(new Uint8Array([0x51, 0x20]), outputKey),
    controlBlock: concat(new Uint8Array([0xc0 | Number(q.y & 1n)]), bytesOfHex(signer.internalKeyHex)),
  };
}
// Exact reveal vsize for fee reserve: witness = sig(65 w/ len) + script + control(33)
export function revealVsize(scriptLen, outputCount = 1) {
  const witnessBytes = 1 + (1 + 64) + (scriptLen < 253 ? 1 : 3) + scriptLen + (1 + 33);
  const base = 4 + 1 + 41 + 1 + 43 * outputCount + 4; // ver+inCount+input+outCount+outs+lock
  const total = base + 2 + witnessBytes; // marker/flag
  return Math.ceil((base * 3 + total) / 4);
}
export function transferVsize(inputCount, outputCount) {
  // P2TR key-path: 57.5 vB/input, 43 vB/output, 10.5 overhead
  return Math.ceil(10.5 + 57.5 * inputCount + 43 * outputCount);
}

// Build+sign commit & reveal for a text inscription. Commit spends agent
// UTXOs; reveal spends commit output 0 -> destination (default signer)
// 330 sat postage, optional change back to signer if reserve exceeds need.
// Returns both signed txs; reveal is only valid after commit confirms.
export async function buildInscribe({ signer, inputs, contentType = 'text/plain;charset=utf-8',
  payload, destination = null, feeRateSatPerVb = 1, extraServiceFeeSat = 0 }) {
  const dest = destination || signer.address;
  const commit = await deriveCommit(signer, contentType, payload);
  const serviceFeeSat = FORGE_SERVICE_SAT_PER_BYTE * payload.length + extraServiceFeeSat;
  const rVsize = revealVsize(commit.script.length, 1);
  const revealFeeSat = Math.ceil(rVsize * feeRateSatPerVb);
  const reserveSat = FORGE_POSTAGE_SAT + revealFeeSat;
  const commitOutputs = [
    { role: 'commit', address: commit.address, amountSat: reserveSat },
    { role: 'forge-fee', address: FORGE_FEE_RECIPIENT, amountSat: serviceFeeSat },
  ];
  const inSum = inputs.reduce((s, i) => s + i.amountSat, 0);
  // fee depends on output count (change or not); try with change first
  let outputs = commitOutputs, feeSat = 0, changeSat = 0;
  for (const withChange of [true, false]) {
    const nOut = commitOutputs.length + (withChange ? 1 : 0);
    feeSat = Math.ceil(transferVsize(inputs.length, nOut) * feeRateSatPerVb);
    changeSat = inSum - reserveSat - serviceFeeSat - feeSat;
    if (withChange && changeSat >= 330) {
      outputs = [...commitOutputs, { role: 'change', address: signer.address, amountSat: changeSat }];
      break;
    }
    if (!withChange) {
      if (changeSat < 0) throw new Error(`INSUFFICIENT_FOR_INSCRIBE need ${reserveSat + serviceFeeSat + feeSat} have ${inSum}`);
      feeSat += changeSat; changeSat = 0; // fold dust into fee
      outputs = commitOutputs;
    }
  }
  const outputScripts = outputs.map((o) => o.role === 'commit' ? commit.scriptPubKey : p2trScript(o.address));
  const signerScript = p2trScript(signer.address);
  const sighashes = await tapSighashes({ inputs, outputs, outputScripts, inputScripts: inputs.map(() => signerScript) });
  const witnesses = [];
  for (const h of sighashes) witnesses.push(concat(new Uint8Array([0x01]), varBytes(bytesOfHex(await signer.signSchnorr(h)))));
  const c = serializeTx(inputs, outputs, outputScripts, witnesses);
  const commitTxid = await txidOf(c.unsigned);

  // Reveal: spend commit:0, output postage to destination; leftover (if
  // reserve was padded) becomes fee. Exact: fee = reserve - 330.
  const revealInputs = [{ txid: commitTxid, vout: 0, amountSat: reserveSat, address: commit.address }];
  const revealOutputs = [{ role: 'destination', address: dest, amountSat: FORGE_POSTAGE_SAT }];
  const revealScripts = [p2trScript(dest)];
  const rHashes = await tapSighashes({
    inputs: revealInputs, outputs: revealOutputs, outputScripts: revealScripts,
    inputScripts: [commit.scriptPubKey], leafHash: commit.leafHash,
  });
  const rSig = bytesOfHex(await signer.signSchnorrInternal(rHashes[0]));
  const rWitness = [concat(new Uint8Array([0x03]), varBytes(rSig), varBytes(commit.script), varBytes(commit.controlBlock))];
  const r = serializeTx(revealInputs, revealOutputs, revealScripts, rWitness);
  const revealTxid = await txidOf(r.unsigned);
  return Object.freeze({
    commitAddress: commit.address, payloadBytes: payload.length,
    serviceFeeSat, reserveSat, commitFeeSat: feeSat, revealFeeSat,
    changeSat, totalCostSat: serviceFeeSat + feeSat + revealFeeSat,
    commit: { txHex: hexOf(c.tx), txid: commitTxid, vsize: Math.ceil((c.unsigned.length * 3 + c.tx.length) / 4) },
    reveal: { txHex: hexOf(r.tx), txid: revealTxid, inscriptionId: revealTxid + 'i0',
      vsize: Math.ceil((r.unsigned.length * 3 + r.tx.length) / 4) },
  });
}

// ---------- coin selection (protected-UTXO exclusion) ----------
function nonEmpty(v) { return Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.keys(v).length > 0 : !!v; }
export function utxoProtected(u) {
  if (!u || typeof u !== 'object') return true;
  if (!/^[0-9a-f]{64}$/.test(u.txid || '') || !Number.isInteger(u.vout) || u.vout < 0
      || !Number.isSafeInteger(u.valueSat) || u.valueSat <= 0) return true;
  if (u.protected || u.inscribed || u.locked || u.domain || u.isDomain || u.katDomain
      || u.unclassified || u.classification === 'unclassified' || u.spendable === false
      || u.spendableAsPlainKat === false) return true;
  if (nonEmpty(u.inscriptions) || nonEmpty(u.inscriptionIds) || nonEmpty(u.runeBalances)
      || nonEmpty(u.runes) || nonEmpty(u.balances)) return true;
  return !!(u.coinbase && !((u.confirmations || 0) > 100));
}
export function utxoDepth(u) {
  let d = null;
  for (const k of ['ancestorCount', 'descendantCount', 'chainDepth']) {
    const v = Number(u && u[k]);
    if (Number.isFinite(v) && v >= 0) d = d === null ? v : Math.max(d, v);
  }
  if (d !== null) return Math.floor(d);
  return u && (u.confirmations || 0) > 0 ? 0 : 1;
}
// Greedy largest-first selection. targetSat excludes fee; feeSatFor(nInputs,withChange).
export function selectCoins(utxos, { targetSat, feeSatFor, maxInputs = 100, dustSat = 330, maxDepth = 20 } = {}) {
  const seen = new Set(), pool = [];
  let exP = { count: 0, sat: 0 }, exD = { count: 0, sat: 0 };
  for (const u of Array.isArray(utxos) ? utxos : []) {
    const key = u && u.txid + ':' + u.vout;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    if (utxoProtected(u)) { exP.count++; if (Number.isSafeInteger(u?.valueSat)) exP.sat += u.valueSat; continue; }
    if (utxoDepth(u) + 1 > maxDepth) { exD.count++; exD.sat += u.valueSat; continue; }
    pool.push(u);
  }
  pool.sort((a, b) => utxoDepth(a) - utxoDepth(b) || b.valueSat - a.valueSat);
  const spendableSat = pool.reduce((s, u) => s + u.valueSat, 0);
  const inputs = []; let inSum = 0;
  for (const u of pool) {
    if (inputs.length >= maxInputs) break;
    inputs.push({ txid: u.txid, vout: u.vout, amountSat: u.valueSat });
    inSum += u.valueSat;
    const feeCh = feeSatFor(inputs.length, true);
    const change = inSum - targetSat - feeCh;
    if (change >= dustSat) return { ok: true, inputs, inSum, feeSat: feeCh, changeSat: change, withChange: true, spendableSat, excludedProtected: exP, excludedDescendant: exD };
    const feeNc = feeSatFor(inputs.length, false);
    if (inSum - targetSat - feeNc === 0) return { ok: true, inputs, inSum, feeSat: feeNc, changeSat: 0, withChange: false, spendableSat, excludedProtected: exP, excludedDescendant: exD };
    if (change > 0 && change < dustSat) {
      // fold dust change into fee
      return { ok: true, inputs, inSum, feeSat: inSum - targetSat, changeSat: 0, withChange: false, spendableSat, excludedProtected: exP, excludedDescendant: exD };
    }
  }
  return { ok: false, code: 'INSUFFICIENT', inputs: [], inSum: spendableSat, spendableSat,
    excludedProtected: exP, excludedDescendant: exD,
    detail: `INSUFFICIENT — spendable ${spendableSat} sat after excluding ${exP.count} protected UTXO(s) (${exP.sat} sat) and ${exD.count} too-deep UTXO(s). Nothing signed.` };
}

// ---------- CSV ----------
export function parseCsv(text) {
  const rows = []; let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [header, ...data] = rows;
  return data.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}
export const csvEscape = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export const satToKat = (sat) => (sat / 1e8).toFixed(8);
