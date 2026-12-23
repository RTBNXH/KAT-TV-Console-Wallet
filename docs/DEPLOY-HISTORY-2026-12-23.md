# TV wallet/miner fix — 2026-12-23

## Root causes (verified live)
1. **Seed import mismatch:** gateway `/wallet` defaulted coin type **1'** (`deriveBoth(words,1,0,0)`, labels m/84'/1', m/86'/1'). Extension + portal web wallet use KAT SLIP-0044 **3001'**: m/86'/3001'/0'/0/0 tkat1p. Same seed → different address, funded account invisible. Scan existed (coin 1+3001, acct 0-5, index 0 only) but default/watch address was wrong, and `deriveBothFromVault()` dropped the BIP39 passphrase.
2. **TV miner no connection:** `GET https://gateway.8ie8ieengine.xyz/pool` → **502 Bad Gateway (Caddy)**; WS upgrade hangs. Pool upstream service on anchor is down — not the TV. Worker/miner files serve 200.
3. **Node/presence/pairing APIs OK:** /status 200 height 1118 peers 1 indexer synced; /api/presence 200; heartbeat POST 200 (count 1); /address 200; pair lookup 404 for bad code (correct).

## Patch (wallet.html in this folder, JS syntax OK)
- Default coin 3001 everywhere (create/import/re-derive), Taproot default watch type.
- Labels m/84'/3001' + m/86'/3001'.
- Re-derive passes stored BIP39 passphrase; addr card gets "Re-derive KAT 3001' addresses" button for existing vaults (same seed, no re-import).
- Scan: coin 3001' first then legacy 1', accounts 0-5, index 0-2, both types, balance/inscriptions per address, Use-this.
- Test (public abandon…about mnemonic): default taproot tkat1p7rljyt78cmevxwy7ewv4sv2ntfdefrhngmp924upxjmas2v5c6jsr0ff6s vs legacy1 tkat1p8wpt9v4frpf3tkn0srd97pksgsxc5hs52lafxwru9kgeephvs7rqjluzml — confirms mismatch was coin type.

## Deploy (blocked: AWS session expired at check)
1. Reauth AWS (DeWayn sign-in), SSM to anchor.
2. Replace served wallet page with this wallet.html (backup first, hash-verify, curl /wallet grep 3001).
3. Restart/check pool upstream service behind Caddy /pool (systemctl list-units | grep -i pool; journalctl), verify WS upgrade 101 + hello/job with a tkat1p address, then TV miner step 3/4.
4. DeWayn: hard-refresh /wallet → Re-derive button (or re-import) → Taproot address should match extension → re-pair TV. His screen is proof.
No seeds handled/exposed. Testnet only, mainnet NO-GO.

## QR pairing restore — 2026-12-23 ~11:05 ET
DeWayn: desktop /wallet "doesn't look like yesterday, QR scan missing."
Diff vs backup `wallet.html.bak-20261223-153904` (c5515797…) proved the
3001' patch removed NO UI — QR lived on /tv, phone camera opened
/wallet?code=NNNNNN. Desktop direct visit only had code entry, phone-width.
Fix deployed live (sha256 fdfd2110…687, backup wallet.html.bak-20261223-pre-qrscan):
in-page "📷 Scan TV QR code" (BarcodeDetector+getUserMedia, host+6-digit
validation, auto lookup), QR image upload fallback, phone-camera instructions,
desktop width 680px, stale BIP84/tkat1q header copy corrected. 3001' kept
(deriveBoth(words,3001), no coin-1 default). Verified: JS node --check,
codeFromQr 6/6, live /wallet 200 desktop+mobile UA hash-identical, /tv 200,
pair lookup bad code 404. Camera scan itself needs DeWayn's device proof
(Safari may lack BarcodeDetector → phone-camera/code fallback shown).

## Desktop QR decoder fallback — 2026-12-23 ~11:10 ET
DeWayn desktop browser: "no built-in QR code scanner" (no BarcodeDetector).
Fix deployed live (sha256 f129d501…cc16, backup wallet.html.bak-20261223-pre-jsqr,
S3 staging deleted): jsQR 1.4.0 minified (130KB, Apache-2.0) bundled INLINE in
wallet.html — no external load. startQrScan now only requires getUserMedia;
BarcodeDetector used if present, else webcam frames -> canvas (max 800px) ->
jsQR every 250ms; detector failure falls through to jsQR. facingMode ideal
(desktop webcam OK). scanQrFile same fallback via Image+canvas (1600px).
Dead-end "no built-in scanner" message removed. 3001' kept.
Verified: both scripts node --check; simulated 800x600 webcam frame with QR
for /wallet?code=123456 decoded by bundled jsQR exactly; codeFromQr accepts
gateway host, rejects foreign; live /wallet 200 hash-identical to local,
/tv 200. Actual desktop webcam scan = DeWayn's proof: hard-refresh /wallet,
Scan TV QR code, allow camera, point webcam at TV QR (or hold phone showing
/tv QR up to webcam). Camera still needs browser permission + HTTPS (gateway is).

## Desktop Show-QR (reverse pairing) — 2026-12-23 ~11:13 ET
DeWayn: wants QR displayed ON desktop to scan with phone, no turning monitor/
camera around; must run desktop/TV/gaming-console browsers, lightweight,
no camera on display device, 6-digit fallback.
Fix deployed live (sha256 9b7d2d50…7410, 222,472 B, backup
wallet.html.bak-20261223-pre-showqr, S3 staging deleted): first card
"📱 Scan with your phone" — auto-shows QR on wide screens (>=760px, no
incoming ?code), button elsewhere. Reuses TV relay: POST /api/pair/create
{device_name:'Desktop screen'} (10-min single-use), QR encodes
https://gateway.8ie8ieengine.xyz/wallet?code=NNNNNN (same page /pair serves),
big 6-digit code + countdown under QR, polls /api/pair/status (X-TV-Token)
every 2s, on paired shows watch address/type + balance (30s refresh),
Unpair/New QR buttons. QR rendered locally by bundled qrcode-generator
1.4.4 (20.5KB, same lib as /tv): SVG -> GIF img (~5KB) -> table -> code-only
fallback, so console/TV browsers need no camera/heavy DOM. Existing
camera scan (jsQR) + coin 3001' kept.
Verified: all 3 scripts node --check; generated QR decoded by bundled jsQR
back to exact wallet URL; full live pair flow with simulated phone
(create->lookup->P-256 approve->status paired, watch address match->
balance 200->revoke PASS, test code 595665); live /wallet hash-identical
to local, /tv 200. DeWayn proof: hard-refresh desktop /wallet -> QR is
already on screen -> scan with phone camera -> approve -> desktop shows
✓ Phone connected + address/balance. Note relay pair_url is /pair?code=
(same wallet page); QR uses /wallet?code= form.

## Light node + pool/solo mining in wallet — 2026-12-23 ~11:16 ET
DeWayn: wallet lost light-node connect + mine pool/solo. Diff on anchor:
original wallet backup (58,892 B, 05:27) and every later backup have
mine=0/solo=0/presence=0 — those panels only ever lived on /tv, never
removed from wallet. Restored them INTO /wallet (same endpoints/worker
as TV): light-node card auto-connects (presence heartbeat 30s, /status
15s, height/peers/mempool/inscriptions/indexer, light-clients count,
honest not-full-node/not-P2P note, Disconnect/Connect button) and
Help-secure-KAT mine card (opt-in toggle, Pool default 1%/0.1 payout
PPLNS terms + Solo direct terms copied from TV, steps 1-4, worker
/miner/kat-miner-worker.js, wss /pool, payout = paired watch address
else local selected 3001' address, mode switch restarts miner).
3001' + QR show + QR scan kept. Deployed sha256 1d24a04d…845,
233,110 B, backup wallet.html.bak-20261223-pre-lightmine, S3 staging
deleted, live /wallet hash-identical, /tv 200.
Verified: 3 scripts node --check; presence heartbeat 200 (desktop=1);
pool WS hello -> job mode=pool height 1132; solo hello -> job
mode=solo height 1132 (header/pow_key/share+network target present).
DeWayn proof: hard-refresh desktop /wallet -> light node connected +
stats, Help secure KAT ON in Pool then Solo, hashrate line appears
(RandomX core warmup can take ~2 min on TV-class hardware).

## Tabs redesign + SegWit/Taproot switch on paired screen — 2026-12-23 ~11:24 ET
DeWayn: no doom scrolling; categories/tabs, collapsible; change wallet
SegWit<->Taproot from desktop/TV/console after pairing, not only phone.
Deployed live sha256 bee558d6…cc79 (backup wallet.html.bak-20261223-pre-tabs,
relay.py.bak-20261223-pre-bothaddr, S3 staging deleted):
- Sticky tab bar, ONE panel at a time: Wallet | Pair/QR | Light Node |
  Mine | Settings. Collapsible <details>: re-derive/scan, paired screens,
  about, light-node explainer, mining steps, QR-photo upload. Default tab:
  incoming code -> Pair; wide screen + no vault -> Pair (QR); else Wallet;
  last tab remembered per session. Tab switch is display-only (QR session,
  light heartbeat, miner worker survive). Create/import get Back buttons.
- Address-type segmented switch (SegWit tkat1q | Taproot tkat1p) in Wallet
  + Settings; balance/watch/mining payout follow selection.
- Paired display switch: phone approve now sends BOTH public addresses
  (watch_addresses); relay.py patched to validate (tkat1q/44, tkat1p/64)
  + store/return them. Desktop/TV/console Pair tab then switches type
  locally — watch address, balance, mining payout update, no seed/phone.
  Old pairings (single address) show plain "re-pair once" note.
- Kept: coin 3001', QR show+scan (jsQR), light node, pool/solo mining.
Verified: node --check; DOM-stub harness (5 panels, one visible, switch
both ways, payout follows, pickAddr, old-pair note) ALL PASS; live /wallet
200 hash-identical, /tv 200; live pair flow create->lookup->approve(both
addrs)->status returns watch_addresses segwit+taproot -> revoke PASS.
DeWayn proof: hard-refresh desktop /wallet -> tabs across top; Pair tab
Show new QR -> scan/approve on phone -> SegWit/Taproot buttons on desktop.
Note: /tv dashboard page itself unchanged (no toggle there); /wallet opened
on TV/console browser has tabs + switch.

## Security lockdown — 2026-12-23 ~13:20 ET
DeWayn: walk-away safety — idle lock, hide balances, phone must approve.
Gateway /wallet (sha256 985e59e3…c8fc7, backup wallet.html.bak-20261223-pre-security):
- Idle auto-lock 5 min default (Settings 1/5/15/30/Never), Lock now button
  (top bar + Settings). Lock overlay blurs app, hides balances/address;
  light node + mining keep running, payout/address-type change guarded
  while locked. Unlock: device wallet password, or fresh QR re-scan —
  phone approves and watch address must match this screen's wallet.
- Eye hide-balances toggle (top bar + Settings), persisted, blur mask.
- Paired watch screen: Send/Etch/Mint/Inscribe/Market "request phone
  approval" (+ optional detail) -> relay request; desktop polls result.
  Watch-only plainly stated: cannot sign, phone completes+signs.
- Phone: polls paired screens every 15s, approval banner, Approve needs
  wallet password, Reject one tap.
Relay (backup relay.py.bak-20261223-pre-security, sha256 608ca3fd…e5190):
POST /api/pair/request (tv token, action enum, detail<=200, max 5 pending,
5-min expiry), POST /api/pair/requests + /request/decide (phone token,
double-decide 409), GET /api/pair/request/status (tv token). Also fixed
watch_addresses missing from approve watch payload (both addr types now
stored/returned — SegWit/Taproot switch on paired screen works again).
NOTE relay restart clears in-memory sessions: existing pairings must re-pair.
Portal 8ie8ieengine.xyz commit 95601585: web-wallet idle auto-lock
(signer destroyed, overlay password unlock), eye hide (pill/pop/drawer
blur), drawer Lock now + auto-lock select. Extension/desktop: eye hides
portal balances; their own app lock still guards keys. check-site 177/177.
Verified live: full pair flow both-addrs, request->phone pending->reject
->desktop sees rejected, etch approve, bad token/action/double-decide
refused, revoke. DOM harness: default 5min, eye toggle, lock/guard/
unlock, idle callback locks. DeWayn proof: walk-away test on desktop/TV
+ phone approval banner; portal hard-refresh lock test.
