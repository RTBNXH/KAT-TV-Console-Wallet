# Gateway API used by the TV/Console wallet

Base: `https://gateway.8ie8ieengine.xyz` — KAT **testnet** (`chain=test`).
All amounts testnet KAT, no value. The watch-only TV pages
(`index.html`, `wallet/tv.html`) are the reference clients; signing
happens on the paired phone, never on the TV.

## Chain / light node

- `GET /status` — chain, height, peers, mempool, inscription count,
  indexer sync state. Polled ~15s by the Light Node tab.
- `POST /api/presence/heartbeat` — light-client presence (90s window).
  Presence count = gateway-visible screens, **not** P2P peers.
- `GET /address/<tkat1…>` — balance/UTXO reads for watch address.

## Pair relay (big screen ⇄ phone)

Display device (TV/console/desktop) needs no camera; phone scans QR
encoding `https://gateway.8ie8ieengine.xyz/wallet?code=NNNNNN`.

- `POST /api/pair/create` `{device_name}` → 6-digit single-use code,
  10-minute expiry, TV token. Display polls status.
- `GET /api/pair/status` (header `X-TV-Token`) — pending/paired, watch
  address(es). Phone approval shares **both** public addresses
  (`watch_addresses {segwit: tkat1q…, taproot: tkat1p…}`, validated
  lengths 44/64) so the big screen can switch SegWit⇄Taproot locally.
- `POST /api/pair/lookup` `{code}` — phone resolves a scanned/typed code.
- `POST /api/pair/approve` — phone approves with watch addresses;
  P-256 device key. No seed/private key ever sent.
- `POST /api/pair/revoke` — unpair either side.
- Relay sessions are in-memory: a relay restart clears pairings, screens
  re-pair once with a fresh QR.

## Phone approval requests (watch-only screen)

- `POST /api/pair/request` (TV token) `{action, detail?}` — action enum
  send/etch/mint/inscribe/market, detail ≤200 chars, max 5 pending,
  5-minute expiry.
- `POST /api/pair/requests` (phone token) — pending list; phone polls
  every 15s and shows an approval banner.
- `POST /api/pair/request/decide` (phone token) — approve (requires phone
  wallet password client-side) / reject; double-decide → 409.
- `GET /api/pair/request/status` (TV token) — approved/rejected/expired.
- Approval acknowledges intent only: the transaction is completed and
  signed on the phone. The display device never receives keys.

## Mining

- Worker: `GET /miner/kat-miner-worker.js` (RandomX, runs in browser).
- Pool: `wss://gateway.8ie8ieengine.xyz/pool` — WebSocket; client sends
  hello with payout tkat1 address + mode (`pool`|`solo`), server returns
  job (height, header, pow key, share/network targets). Pool terms shown
  in UI: 1% fee, 0.1 KAT payout, PPLNS. Solo pays direct.
- Mining is opt-in, toggle in Mine tab; switching Pool⇄Solo restarts the
  miner in the new mode. Payout address cannot change while locked.

## Wallet derivation

- KAT SLIP-0044 coin type **3001'**: Taproot `m/86'/3001'/0'/0/0`
  (tkat1p, default), SegWit `m/84'/3001'/0'/0/0` (tkat1q). Same seed as
  extension/portal wallets → same addresses. Account scan also checks
  legacy coin 1' (early TV wallet bug) so old funds stay findable.
- Vault: PBKDF2 + AES-GCM encrypted in browser storage on that device.
