<p align="center">
  <img src="assets/kat-logo.svg" alt="Killah Audio Tools KAT" width="560">
</p>

<h1 align="center">KAT TV / Console Wallet</h1>

<p align="center">Big-screen KAT testnet wallet for TV, game console and desktop browsers — Bytecoin-style GUI, remote-friendly.</p>

> **TESTNET ONLY.** KAT mainnet is not live and testnet KAT has no market
> value. Never reuse a seed/password from elsewhere, never type a seed into
> chat or an issue. Unaudited, as-is.

## The new big-screen wallet (`index.html`)

White top bar with the Killah Audio Tools logo, wallet address + copy,
total balance on the right; left sidebar **Overview / Send KAT /
Transactions / Contacts / Node / Miner** (blue selected); contacts table
with **Add contact**; bottom status bar with sync state, top block height
and UTC clock.

- **TV remote / keyboard:** arrow keys move focus (big yellow focus ring),
  Enter selects, Esc/Back returns to the sidebar. Large text and buttons.
- **Wallet:** create (12-word seed shown once — write it on paper) or import
  a seed. Stored only as an AES-GCM encrypted vault (PBKDF2, 600k rounds)
  in this browser's local storage; signing happens locally, keys never
  leave the device. Taproot `tkat1p…` (BIP86, coin type 1').
- **Send:** contact picker or manual address, amount, fee rate, password,
  explicit confirm dialog, local signing, gateway broadcast, txid shown.
  Inscription/rune-protected UTXOs are excluded from coin selection.
- **Transactions / Contacts:** gateway activity + this device's sent log;
  contacts stored locally, validated as `tkat1p` addresses.
- **Node:** light-client status from the gateway (height/peers/mempool).
  Honest label: a TV browser is **not** a P2P peer and does not validate
  blocks. Full node = [KAT-Lite-Pi-Node](https://github.com/RTBNXH/KAT-Lite-Pi-Node).
- **Miner:** no fake mining. Browsers can't mine RandomX effectively; the
  Miner panel shows your payout address for the Pi miner (proven finding
  real testnet blocks) and links the legacy opt-in browser miner page.

⚠ A wallet created on a TV can be spent by anyone with the remote **and**
your password. On screens you don't fully control, use the watch-only
pairing flow in `wallet/tv.html` (phone holds keys, TV never signs).

## Run it

Any static host or local server (ES modules need http/https, not file://):

```bash
python3 -m http.server 8080   # then open http://localhost:8080/
```

On a TV/console, open the hosted page in the built-in browser and use the
remote D-pad. Gateway reads/broadcast go to
`https://gateway.8ie8ieengine.xyz`; if your host origin is not allowlisted
by the gateway, balance/broadcast will fail with a clear error — serve it
from the KAT portal origin for full function.

## Legacy pages (kept, functional)

- `wallet/tv.html` — previous live big-screen page: phone pairing QR/code,
  watch-only send approval relay, SegWit⇄Taproot, light node, browser
  pool/solo miner, settings + console storage allocation.
- `wallet/wallet.html` — complete single-file phone/desktop wallet page.
- `docs/API.md` — gateway endpoints (status, pair relay, presence, pool).
- `docs/CONSOLE-FULL-NODE-STORAGE-DESIGN-2026-12-23.md`,
  `docs/DEPLOY-HISTORY-2026-12-23.md` — design/deploy records.

## Layout

| Path | What |
|---|---|
| `index.html`, `styles.css`, `app.js` | New Bytecoin-style TV wallet |
| `lib/kat.mjs`, `lib/words.js` | BIP39/32/86/340 signing library (browser port of KAT Lite) |
| `assets/kat-logo.svg` | Killah Audio Tools main logo (SVG data-URI; PNG originals ship via Releases — binary upload limit) |
| `assets/kat-emblem.svg` | Panther emblem small icon / favicon |
| `tests/test_wallet.mjs` | Offline logic tests (`node tests/test_wallet.mjs`) |

## Security

No secrets, keys, credentials, personal addresses or private IPs in this
repo. The only `tkat1…` address in code is the public Forge fee recipient
(protocol parameter) plus a published BIP86 test vector in tests.

## License

AGPLv3 (standing RTBNXH license), same as the KAT chain repo.

<!-- Replace the "new big-screen wallet" wallet/send bullets with: -->
- **Login = QR pairing (same as before):** the GUI opens on a pairing gate.
  TV/console shows a QR code + 6-digit code; scan with your phone, approve
  in the KAT wallet. Code is single-use, expires in 10 minutes, and can be
  revoked any time (Disconnect phone). No seed, private key or wallet
  password is ever typed or stored on the TV.
- **Watch-only:** paired SegWit/Taproot addresses, balance, receive QR and
  history on the big screen. **Send** creates a phone-approval request;
  approval and signing happen on the phone only.
- **Miner:** honest labels — stock PS4 browser is viewer-only; Xbox Edge
  can run the opt-in browser miner; Pi miner payout address shown.
