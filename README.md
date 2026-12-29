<p align="center">
  <img src="assets/kat-logo.svg" alt="Killah Audio Tools KAT" width="560">
</p>

<h1 align="center">KAT TV / Console Wallet</h1>

> **Status — 2026-12-29:** KAT testnet is live; check current height/peers at https://gateway.8ie8ieengine.xyz/api/status and explore at https://8ie8ieengine.xyz. Testnet KAT has no value. KAT mainnet is NOT live and remains NO-GO until independent review. CPU-only RandomX; AuxPoW inert; 12.375 KAT/block; 150-second target. Build functional technology that lasts.

<p align="center">Big-screen KAT testnet wallet for TV, game console and desktop browsers — Bytecoin-style GUI, remote-friendly, watch-only.</p>

> **TESTNET ONLY.** KAT mainnet is not live and testnet KAT has no market
> value. Never type a seed into a TV/console, chat, or an issue.
> Unaudited, as-is.

## Watch-only by design (KAT-2026-017/046)

There is **no seed, private key, wallet password, or signing code** in
this repo's shipped artifact — `tests/test_no_seed.mjs` scans every
shipped file and fails if a mnemonic/signer/vault/password path
reappears. The former single-file seed wallet page and BIP39 signing
library were removed from this repo; phone/desktop wallets live in
their own repos.

- **Login = QR pairing:** the GUI opens on a pairing gate. The
  TV/console shows a QR code + 6-digit code; scan with your phone and
  approve in the KAT wallet. The code is single-use, expires in
  10 minutes, and can be revoked any time (Disconnect phone).
- **Watch-only:** paired SegWit/Taproot addresses, balance, receive QR
  and history on the big screen. **Send** creates a phone-approval
  request; approval and signing happen on the phone only. Send requests
  are additionally gated on gateway witness agreement (fail-closed).
- **TV remote / keyboard:** arrow keys move focus (big yellow focus
  ring), Enter selects, Esc/Back returns to the sidebar. Large text
  and buttons.
- **Node:** light-client status from the gateway (height/peers/mempool).
  Honest label: a TV browser is **not** a P2P peer and does not validate
  blocks. Full node = [KAT-Lite-Pi-Node](https://github.com/RTBNXH/KAT-Lite-Pi-Node).
- **Assets + send selector (2026-12-29):** Overview shows inventory
  cards for KAT, **KATRUNES** (display rename; internal/API `runes`
  names and runestone encoding unchanged), Katordinals, KATLAS plots,
  characters and domains (.kat/.kom/.rom/.8ie), with Katoshi display
  (1 KAT = 100,000,000 Katoshi). Categories the gateway does not index
  show **UNKNOWN**, never zero. Send offers the same selector: KAT and
  KatRunes go to the paired phone for approval/signing; protected-UTXO
  categories without a verified single-asset PSBT builder are blocked
  fail-closed — never spent as plain KAT, never a fake transfer.
- **Rare KATs (2026-12-29):** Rare Satoshis display as **Rare KATs** (unit Katoshi) — milestone moments are Rare KATs. API/internal aliases (`rare-sat`, `rareSats`, `/rare-sats`) are kept for compatibility; Rare KAT UTXOs stay protected, never spent as plain KAT.
- **Miner:** honest labels — stock PS4 browser is viewer-only; Xbox Edge
  can run the opt-in browser miner; Pi miner payout address shown.

If an old build left a vault in this browser's local storage, the GUI
offers to delete it; it is never used. Only delete it if that seed is
safely backed up on paper/phone.

## Run it

Any static host or local server (ES modules need http/https, not file://):

```bash
python3 -m http.server 8080   # then open http://localhost:8080/
```

On a TV/console, open the hosted page in the built-in browser and use the
remote D-pad. Gateway reads go to `https://gateway.8ie8ieengine.xyz`;
if your host origin is not allowlisted by the gateway, balance reads
will fail with a clear error — serve it from the KAT portal origin for
full function.

## Pages

- `index.html` + `app.js` — Bytecoin-style watch-only TV wallet (QR
  pairing gate, send-request relay, gateway witness gate).
- `wallet/tv.html` — previous live big-screen page: phone pairing
  QR/code, watch-only send approval relay, SegWit⇄Taproot, light node,
  browser pool/solo miner, settings + console storage allocation.
  Also watch-only: no seed/signing path.
- `docs/API.md` — gateway endpoints (status, pair relay, presence, pool).
- `docs/CONSOLE-FULL-NODE-STORAGE-DESIGN-2026-12-23.md`,
  `docs/DEPLOY-HISTORY-2026-12-23.md` — design/deploy records.

## Layout

| Path | What |
|---|---|
| `index.html`, `styles.css`, `app.js` | Watch-only TV wallet GUI |
| `lib/pairing.mjs`, `lib/qr.js`, `lib/gateway-list.mjs` | QR pairing, QR rendering, gateway witness gate |
| `assets/kat-logo.svg` | Killah Audio Tools main logo |
| `assets/kat-emblem.svg` | Panther emblem small icon / favicon |
| `tests/test_tv_pairing.mjs` | Offline pairing tests |
| `tests/test_gateway_list.mjs` | Offline gateway/witness gate tests |
| `tests/test_no_seed.mjs` | No-seed shipped-artifact scan (KAT-2026-046) |

## Tests (offline)

```bash
node tests/test_tv_pairing.mjs
node tests/test_gateway_list.mjs
node tests/test_no_seed.mjs
```

Hardware proof (real TV/console + phone scan) is **unverified** — see
the remediation matrix KAT-2026-017.

## Security

No secrets, keys, credentials, personal addresses or private IPs in this
repo.

## License

AGPLv3 (standing RTBNXH license), same as the KAT chain repo.
