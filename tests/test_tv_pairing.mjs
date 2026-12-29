// Offline tests for the watch-only TV GUI. Run: node tests/test_tv_pairing.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createPairing, PAIR_KEY } from '../lib/pairing.mjs';
import { qrMatrix, qrSvg } from '../lib/qr.js';

let pass = 0; const ok = (name, fn) => { fn(); pass++; console.log('ok -', name); };
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const app = read('../app.js'), index = read('../index.html');

// 1. No seed/private-key/password/signing surface in the TV GUI
ok('no seed or signing code in TV GUI', () => {
  for (const bad of ['generateMnemonic','validateMnemonic','createSigner',
    'encryptVault','decryptVault','signTransfer','kat-tv-vault\', JSON',
    'type="password"','id="seed"','Import seed','Create new wallet',
    '/api/tx/broadcast'])
    assert.ok(!app.includes(bad) && !index.includes(bad), 'found: ' + bad);
});
ok('pairing gate is the default state', () => {
  assert.ok(index.includes('Not paired — scan the QR code'));
  assert.ok(app.includes('enterGate') && app.includes('pairing.isPaired'));
  assert.ok(app.includes('approve and sign on your paired phone'));
});

// 2. QR encoder structure
ok('QR matrix size/format/dark module', () => {
  const m = qrMatrix('https://gateway.8ie8ieengine.xyz/pair?code=066377');
  assert.equal(m.length, 33); // version 4
  assert.ok(m.every(r => r.length === 33 && r.every(v => v === 0 || v === 1)));
  assert.equal(m[0][0], 1); assert.equal(m[0][6], 1); assert.equal(m[6][0], 1);
  assert.equal(m[33 - 8][8], 1); // dark module
  // format info (M, mask 0) = 0x5412 around finder
  const bits = [0,1,2,3,4,5].map(i => m[8][i]);
  assert.deepEqual(bits, [0,1,0,0,1,0]);
  assert.ok(qrSvg('tkat1p' + 'q'.repeat(58), 220).startsWith('<svg'));
  assert.throws(() => qrMatrix('x'.repeat(200)));
});

// 3. Pairing state machine with a mock relay
function mockRelay() {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null,
    setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k) };
  let state = 'pending', decided = 'pending';
  const fetchFn = async (url, opts={}) => {
    const json = body => ({ ok: true, status: 200, json: async () => body });
    if (url.endsWith('/api/pair/create')) return json({
      session_id:'s1', code:'123456', tv_token:'tok',
      pair_url:'https://gateway.8ie8ieengine.xyz/pair?code=123456',
      expires_at: Math.floor(Date.now()/1000) + 600 });
    if (url.includes('/api/pair/status')) return json(state === 'paired'
      ? { state, watch: { wallet_label:'phone',
          watch_address:'tkat1p' + 'q'.repeat(58),
          watch_addresses:{ taproot:'tkat1p'+'q'.repeat(58),
                            segwit:'tkat1q'+'q'.repeat(38) } } }
      : { state });
    if (url.endsWith('/api/pair/revoke')) { state='revoked'; return json({ok:true}); }
    if (url.endsWith('/api/pair/request')) return json({ id:'r1' });
    if (url.includes('/api/pair/request/status')) return json({ state: decided });
    throw new Error('unexpected ' + url);
  };
  return { storage, fetchFn, setState: s => state = s, setDecided: s => decided = s };
}
const r = mockRelay();
const p = createPairing({ gw:'https://gw', fetchFn:r.fetchFn, storage:r.storage });
await p.create();
assert.equal(p.isPaired, false); pass++; console.log('ok - unpaired before approval');
assert.equal((await p.poll()).state, 'pending');
assert.equal(p.isPaired, false); pass++; console.log('ok - pending does not unlock');
r.setState('paired');
await p.poll();
assert.equal(p.isPaired, true);
assert.ok(p.paired.watch_address.startsWith('tkat1p'));
assert.equal(p.session.code, null); // single-use code spent
pass++; console.log('ok - paired replaces placeholder, code spent');
const saved = JSON.parse(r.storage.getItem(PAIR_KEY));
assert.deepEqual(Object.keys(saved).sort(), ['expires_at','session_id','tv_token']);
pass++; console.log('ok - storage holds session token only, no keys');
const req = await p.requestSend('Send 1 tKAT to tkat1p…');
assert.equal(req.id, 'r1');
r.setDecided('approved');
assert.equal((await p.requestStatus('r1')).state, 'approved');
pass++; console.log('ok - send is a phone-approval request');
await p.revoke();
assert.equal(p.isPaired, false);
assert.equal(r.storage.getItem(PAIR_KEY), null);
await assert.rejects(() => p.requestSend('x'), /Pair your phone/);
pass++; console.log('ok - revoke disconnects and blocks requests');

// 4. Expiry: unpaired code past expiry never unlocks
const r2 = mockRelay();
const p2 = createPairing({ gw:'https://gw', fetchFn:r2.fetchFn,
  storage:r2.storage, now: () => Date.now() + 601000 });
await p2.create();
assert.equal((await p2.poll()).state, 'expired');
assert.equal(p2.isPaired, false);
pass++; console.log('ok - expired code does not unlock');

console.log(`\n${pass} checks passed`);
