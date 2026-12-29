// KATRUNES rename + asset selector: inventory cards, domain TLDs,
// UNKNOWN (never invented zero), protected warnings, fail-closed
// sends, Katoshi display. Offline. node tests/test_assets.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSET_CATEGORIES, DOMAIN_TLDS, assertSendAllowed,
  buildAssetInventory, classifyAsset, domainTld, formatKatWithKatoshi,
  sendSelectorOptions } from '../lib/assets.mjs';

assert.deepEqual(DOMAIN_TLDS, ['.kat', '.kom', '.rom', '.8ie']);
assert.deepEqual(ASSET_CATEGORIES.map((c) => c.id),
  ['kat', 'katrunes', 'katordinals', 'katlas', 'characters', 'domains']);
assert.equal(formatKatWithKatoshi(150000000), '1.5 KAT (150,000,000 Katoshi)');
assert.equal(formatKatWithKatoshi(null), 'UNKNOWN');
assert.equal(domainTld('killah.kat'), '.kat');
assert.equal(domainTld('a.kom'), '.kom');
assert.equal(domainTld('a.rom'), '.rom');
assert.equal(domainTld('a.8ie'), '.8ie');
assert.equal(domainTld('a.com'), null);
assert.equal(classifyAsset({ plotId: 50005000 }), 'katlas');
assert.equal(classifyAsset({ characterName: 'Kujo' }), 'characters');
assert.equal(classifyAsset({ name: 'store.kat' }), 'domains');
assert.equal(classifyAsset({ id: 'abc123i0', contentType: 'image/png' }),
  'katordinals', 'bare inscription is Katordinal, not a guessed subset');

// Gateway without subset indexing: subsets UNKNOWN, not zero.
let cards = buildAssetInventory({ balanceSat: 200000000, spendableSat: 150000000,
  protectedUtxoCount: 2, inscriptionCount: 3,
  inscriptions: [{ id: 'a1i0' }, { id: 'b2i0' }, { id: 'c3i0' }],
  runeBalances: [{ id: '1:1', spacedName: 'FORGE•KAT', displayAmount: '10' }] });
const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
assert.match(byId.kat.detail, /1\.5 KAT \(150,000,000 Katoshi\)/);
assert.match(byId.kat.detail, /2 protected UTXO/);
assert.equal(byId.katrunes.count, 1);
assert.match(byId.katrunes.detail, /FORGE•KAT/);
assert.equal(byId.katordinals.count, 3);
assert.equal(byId.katlas.count, null);
assert.match(byId.domains.detail, /UNKNOWN — NOT INDEXED/);
for (const id of ['katrunes', 'katordinals', 'katlas', 'characters', 'domains'])
  assert.match(byId[id].warning, /never spend as plain KAT/);

// Classified/dedicated data is counted, per-TLD for domains.
cards = buildAssetInventory({ inscriptions: [], runeBalances: [],
  katlasPlots: [{ plotId: 50005000 }],
  characters: [{ characterName: 'Kujo' }],
  domains: [{ name: 'a.kat' }, { name: 'b.kom' }, { name: 'c.rom' },
    { name: 'd.8ie' }, { name: 'e.kat' }] });
const c2 = Object.fromEntries(cards.map((c) => [c.id, c]));
assert.equal(c2.katlas.count, 1);
assert.equal(c2.characters.count, 1);
assert.equal(c2.domains.count, 5);
assert.match(c2.domains.detail, /\.kat 2 · \.kom 1 · \.rom 1 · \.8ie 1/);
assert.equal(c2.katrunes.count, 0, 'reported empty is a real zero');

// Selector lists every category; only KAT/KatRunes sendable.
assert.deepEqual(sendSelectorOptions().map((o) => o.value),
  ['kat', 'katrunes', 'katordinals', 'katlas', 'characters', 'domains']);
assert.equal(assertSendAllowed('kat').ok, true);
assert.equal(assertSendAllowed('katrunes').ok, true);
assert.equal(assertSendAllowed('rune').ok, true, 'legacy value at boundary');
for (const id of ['katordinals', 'katlas', 'characters', 'domains', 'nope']) {
  const r = assertSendAllowed(id);
  assert.equal(r.ok, false, id + ' must fail closed');
  assert.match(r.reason, /nothing/i);
}

// Shipped TV surfaces: KATRUNES label, no seed/signing regression.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'app.js'), 'utf8');
const legacy = readFileSync(join(root, 'wallet/tv.html'), 'utf8');
assert.match(app, /KATRUNES/);
assert.match(app, /approve and sign on your paired phone/);
assert.doesNotMatch(app, />Runes</);
assert.match(legacy, /KATRUNES/);
assert.doesNotMatch(legacy, /Runes: /);
assert.match(legacy, /Katoshi\/vB/);
console.log('PASS assets: KATRUNES/Katoshi, 6 inventory cards, domain TLDs, ' +
  'UNKNOWN subsets, protected warnings, fail-closed selector');
