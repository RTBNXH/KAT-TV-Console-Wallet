// KAT-2026-046/017: the shipped TV/console artifact must contain no
// seed-capable code path — no mnemonic generation/import, no signer,
// no vault encryption, no private-key handling, no password field.
// Watch-only pairing only; signing happens on the paired phone.
// node tests/test_no_seed.mjs  (offline, reads repo files only)
import assert from 'node:assert';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Quarantined/removed seed-capable files must stay gone.
for (const gone of ['wallet/wallet.html', 'lib/kat.mjs', 'lib/words.js']) {
  assert.equal(existsSync(join(root, gone)), false,
    `${gone} must not ship in the TV artifact (KAT-2026-046)`);
}

const shipped = ['index.html', 'app.js', 'styles.css', 'wallet/tv.html'];
for (const dir of ['lib', 'assets']) {
  for (const name of readdirSync(join(root, dir))) {
    const p = join(dir, name);
    if (statSync(join(root, p)).isFile()) shipped.push(p);
  }
}

const FORBIDDEN = [
  /generateMnemonic/, /validateMnemonic/, /normalizeMnemonic/,
  /createSigner/, /signTransfer/, /mnemonicToSeed/,
  /encryptVault/, /decryptVault/, /privateKey/i, /seedPhrase/i,
  /type\s*=\s*["']password["']/i,
  /\babandon ability able about above absent\b/, // BIP39 wordlist
];
for (const rel of shipped) {
  const text = readFileSync(join(root, rel), 'utf8');
  for (const pattern of FORBIDDEN) {
    assert.equal(pattern.test(text), false,
      `${rel} contains seed-capable pattern ${pattern} (KAT-2026-046)`);
  }
}

// README must not advertise a seed wallet on the TV.
const readme = readFileSync(join(root, 'README.md'), 'utf8');
assert.equal(/create \(12-word seed|import\s+a seed|signing happens locally/i
  .test(readme), false, 'README still advertises TV seed wallet');

console.log(`PASS no-seed scan: ${shipped.length} shipped files, ` +
  'no mnemonic/signer/vault/password path (KAT-2026-046)');
