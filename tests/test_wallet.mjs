// Offline tests: node tests/test_wallet.mjs  (no network, nothing broadcast)
import assert from 'node:assert';
import { generateMnemonic, validateMnemonic, createSignerFromMnemonic,
  encryptVault, decryptVault, decodeTaproot, selectCoins, signTransfer,
  transferVsize } from '../lib/kat.mjs';

const seed = await generateMnemonic(128);
assert.equal(seed.split(' ').length, 12);
assert.equal(await validateMnemonic(seed), true);
assert.equal(await validateMnemonic(seed.replace(/\w+$/, 'zzzz')), false);

const signer = await createSignerFromMnemonic(seed);
assert.match(signer.address, /^tkat1p[0-9a-z]{58}$/);
assert.ok(decodeTaproot(signer.address, 'tkat'));
assert.equal(decodeTaproot('tkat1pinvalid', 'tkat'), null);
// deterministic re-derive
const again = await createSignerFromMnemonic(seed);
assert.equal(again.address, signer.address);

const vault = await encryptVault('test-password-123', { mnemonic: seed });
assert.equal((await decryptVault('test-password-123', vault)).mnemonic, seed);
await assert.rejects(decryptVault('wrong-password', vault));

const dest = 'tkat1p8wpt9v4frpf3tkn0srd97pksgsxc5hs52lafxwru9kgeephvs7rqjluzml'; // BIP86 test vector
const utxos = [{ txid: '11'.repeat(32), vout: 0, valueSat: 200000000 }];
const sel = selectCoins(utxos, { targetSat: 100000000,
  feeSatFor: (n, ch) => Math.ceil(transferVsize(n, ch ? 2 : 1) * 1) });
assert.equal(sel.ok, true);
const signed = await signTransfer({ version: 3, chainId: 'kat-testnet',
  feeSat: sel.feeSat, transfer: { destination: dest, amountSat: 100000000 },
  inputs: sel.inputs,
  outputs: [{ address: dest, amountSat: 100000000, role: 'destination' },
            { address: signer.address, amountSat: sel.changeSat, role: 'change' }] }, signer);
assert.match(signed.txid, /^[0-9a-f]{64}$/);
assert.ok(signed.txHex.length > 200);
console.log('PASS wallet logic: mnemonic, signer, vault, coin-select, sign (not broadcast)');
