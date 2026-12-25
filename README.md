# KAT TV / Console Wallet — Light Node + Miner

**Killah Audio Tools (K.A.T.) — Pioneer & Creator, RTBNXH. Building since 1997.**

The big-screen edition of KAT: a wallet, light node, and miner that run in
the web browser already on your **TV, game console, or desktop** — no
install, no download, no camera needed on the big screen. Your phone holds
the keys; the TV/console screen is watch-only and can never sign alone.

> **TESTNET ONLY.** KAT mainnet is **not live** (NO-GO pending outside
> audit). Testnet coins have no value. Nothing here is listed, priced, or a
> promise of return.

## Beginner start (2 minutes)

1. On the TV / console / desktop browser, open
   **https://8ie8ieengine.xyz/tv.html** (live big-screen page, paired
   Wallet-first, 8IE8IE Engine tab embedded, send = phone-approval relay —
   the TV never holds keys/signs). Gateway `/tv` + `/wallet` still serve
   older pages pending parity deploy.
2. A **QR code + 6-digit code** shows on screen automatically.
3. Scan the QR with your **phone camera** (or type the 6-digit code in the
   phone wallet) and approve on the phone.
4. The big screen flips to **“✓ Phone connected”** with your watch address
   and balance. Done — that's pairing.

No phone handy? The same page can create/import a wallet on that device
(12/24-word seed, KAT coin type **3001'**), and a webcam can scan a TV QR
from a desktop. Never type your seed anywhere except your own wallet page,
and never share it.

## Tabs — no doom scrolling

One panel at a time: **Wallet | Pair/QR | Light Node | Mine | Settings**,
with collapsible sections inside each.

- **Wallet** — balance, receive address, **SegWit (tkat1q) ⇄ Taproot
  (tkat1p)** switch. The switch works on the paired TV/console/desktop
  screen too, not just the phone: balance, watch address, and mining
  payout follow your pick. No seed ever leaves the phone.
- **Pair/QR** — show a fresh QR / 6-digit code (single-use, 10-minute
  expiry), unpair, camera-scan a QR, or upload a QR photo.
- **Light Node** — auto-connects: live height, peers, mempool,
  inscriptions, indexer state, and “Light clients online” (gateway-visible
  screens, honestly labelled — light clients are **not** P2P peers and do
  not relay blocks; this is not a full node).
- **Mine** — opt-in only, never auto-starts. **Pool** (default; 1% fee,
  0.1 KAT payout threshold, PPLNS) or **Solo** (direct pay). Payout goes
  to the paired watch address, or the wallet on that device. RandomX core
  warmup can take ~2 minutes on TV-class hardware before hashrate shows.
  Mining a TV/console is for participation and fun — testnet only.
- **Settings** — address type, auto-lock timer, hide balances, re-derive /
  scan accounts (coin 3001' first, legacy 1' scan for old wallets), and
  **console node storage allocation** (below).

## Console node storage allocation (prototype)

Settings → **💾 Console node storage allocation**: pick how much of this
browser's storage KAT may use — slider + presets **1 / 5 / 10 / 25 / 50 GB**
+ custom GB. The page probes the real browser quota
(`navigator.storage.estimate`), OPFS and IndexedDB availability, and
persistent-storage status, then says plainly whether your allocation fits.
Mode: **Pruned** (recommended; headers + UTXO set + recent blocks) or
**Archival** (every block), **txindex off by default**.

Honest limits: this is a storage **cap** for a future pruned validation
node — it is **not yet a full consensus node** (WASM katd validation has
not shipped; a browser tab takes no inbound P2P and stops when closed; a
web page cannot claim console game-drive space, only its site quota). A
native console full-node app needs Sony/Microsoft developer + store
approval. Full node today = the portable-drive edition. Design:
`docs/CONSOLE-FULL-NODE-STORAGE-DESIGN-2026-12-23.md`.

## Security — walk-away safe

- **Idle auto-lock** (5 minutes default; 1/5/15/30/Never in Settings) plus
  a **Lock now** button. Locked screen blurs everything and hides
  balances/address. Light node and mining keep running; payout address and
  SegWit/Taproot can't be changed while locked.
- **Unlock** with that device's wallet password, or a fresh **phone QR
  re-scan** — the phone approves and its address must match this screen.
- **Hide-balances eye** toggle, remembered.
- **Phone approval:** the paired big screen is watch-only and plainly says
  it **cannot sign**. Tapping Send / Etch / Mint / Inscribe / Market there
  sends an approval request to your phone; approving needs the phone
  wallet password, rejecting is one tap. The actual transaction is
  completed and signed **on the phone** — the TV/console never gets keys.
- Pairing codes are single-use and expire in 10 minutes. Re-pairing after a
  relay restart is normal.

## How it fits the KAT family

| Edition | Where it runs | Node type |
|---|---|---|
| **This repo — TV/Console Wallet** | TV, game console, desktop browser | Light node + browser miner |
| KAT-TESTNET-PORTABLE-DRIVE | External / thumb / flash drive | Full node, chain on the drive |
| 8IE8IE Engine portal (8ie8ieengine.xyz) | Any browser | Explorer, FORGE, markets, .kat domains |
| KATORDINALS WALLET | Browser extension / desktop / Android | Signing wallet |

## What's in this repo

- `wallet/tv.html` — the live big-screen page served at
  `8ie8ieengine.xyz/tv.html` (87,936 B, sha256 `db77dd50…e869`, verified
  byte-identical to live 2026-12-25): Pair/QR + Settings sub-tabs, paired
  opens Wallet first, Engine tab, phone-approval send relay.
- `wallet/wallet.html` — the complete single-file wallet/light-node/miner
  page served at `gateway.8ie8ieengine.xyz/wallet` (QR show + camera scan
  with bundled jsQR fallback, tabs, SegWit/Taproot, security lock, phone
  approval). Self-contained; no external loads.
- `docs/API.md` — gateway endpoints this page talks to (pair relay,
  presence, status, pool WebSocket, miner worker).
- `docs/DEPLOY-HISTORY-2026-12-23.md` — build/deploy record with hashes.
- `SHA256.txt` — file hashes for verification.

Honest scope: the pair-relay server (`relay.py`),
pool server, and `/miner/kat-miner-worker.js` currently run on the KAT
testnet anchor and their server source is not in this package yet — the
API contract they implement is documented in `docs/API.md`, and the wallet
page here is the exact client that talks to them. No secrets, keys, or
credentials are in this repo.

## License

AGPLv3 (standing RTBNXH license), same as the KAT chain repo.
