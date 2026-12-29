// KAT TV / Console Wallet — Bytecoin-style GUI, watch-only pairing gate.
// Ivan's rule: same login as before. TV shows QR + code, phone scans and
// approves, TV stays watch-only, signing happens on the phone. There is
// deliberately no seed/private-key/password field and no signing code here.
import { createPairing, satToKat, isTkatAddress } from './lib/pairing.mjs';
import { qrSvg } from './lib/qr.js';
import { probeAll, formatRow } from './lib/gateway-list.mjs';
import { checkForUpdate, skipVersion, remindLater } from './lib/update-manifest.mjs';
import { assertSendAllowed, buildAssetInventory, sendSelectorOptions } from './lib/assets.mjs';

const GW = 'https://gateway.8ie8ieengine.xyz';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pairing = createPairing({ gw: GW, fetchFn: fetch.bind(window),
  storage: localStorage });
let address = '', addresses = {}, balanceSat = null, chain = null, portfolio = null;
let section = 'overview', pollTimer = null, reqTimer = null;
let gatewayState = null; // gateway1/2/3 cross-check + value gate (011/022)

const contacts = {
  get list(){ try{return JSON.parse(localStorage.getItem('kat-tv-contacts'))||[]}catch{return[]} },
  set list(v){ localStorage.setItem('kat-tv-contacts', JSON.stringify(v)) },
};
const SECTIONS = [
  ['overview','⌂','Overview'],['send','➤','Send'],
  ['tx','☰','Transactions'],['contacts','👤','Contacts'],
  ['node','⬢','Node'],['miner','⛏','Miner']];
$('#side').innerHTML = SECTIONS.map(([id,ico,label]) =>
  `<button data-sec="${id}" disabled><span class="ico">${ico}</span>${label}</button>`).join('') +
  '<button id="disconnect" disabled>Disconnect phone</button>';
document.querySelectorAll('#side button[data-sec]').forEach(b =>
  b.onclick = () => { if (pairing.isPaired) show(b.dataset.sec); });
$('#disconnect').onclick = async () => {
  if (!confirm('Disconnect this phone from the TV?')) return;
  await pairing.revoke(); enterGate('Disconnected. Scan a new QR code to pair again.');
};

async function gw(path, opts){
  const r = await fetch(GW + path, opts);
  if (!r.ok) throw new Error('Gateway HTTP ' + r.status);
  return r.json();
}
function header(){
  $('#address').textContent = pairing.isPaired
    ? address : 'Not paired — scan the QR code with your phone';
  $('#balance').textContent = pairing.isPaired && balanceSat != null
    ? satToKat(balanceSat) : '—';
  $('#copy').disabled = !pairing.isPaired;
}
$('#copy').onclick = async () => {
  if (!address) return;
  try{ await navigator.clipboard.writeText(address); $('#copy').textContent='Copied ✓'; }
  catch{ $('#copy').textContent = address; }
  setTimeout(()=>$('#copy').textContent='Copy address',2000);
};

// ---- Pairing gate: nothing wallet-like is reachable before this passes ----
async function enterGate(note=''){
  address=''; addresses={}; balanceSat=null;
  document.querySelectorAll('#side button').forEach(b=>b.disabled=true);
  $('#layout').classList.add('gated'); header();
  $('#panel').innerHTML = `<div class="pairgate">
    <h2>Pair your phone</h2>
    <p>Scan this QR code with your phone camera, then approve in the KAT
    wallet. This TV/console is <b>watch-only</b>: your seed and keys stay
    on your phone, and every send is approved and signed there.</p>
    <div id="qrbox" class="qrbox">Getting a pairing code…</div>
    <div class="paircode" id="paircode">------</div>
    <p id="pairstatus">${esc(note)}</p>
    <p class="lbl">No camera? Open <b>gateway.8ie8ieengine.xyz/wallet</b>
    on your phone and enter the code. Code is single-use and expires.</p>
    <button class="btn" id="newcode">New code</button></div>`;
  $('#newcode').onclick = () => enterGate();
  $('#newcode').focus();
  try{
    const s = await pairing.create();
    $('#qrbox').innerHTML = qrSvg(s.pair_url, 420);
    $('#paircode').textContent = s.code;
    clearInterval(pollTimer);
    pollTimer = setInterval(pollPair, 2000); pollPair();
  }catch(e){
    $('#qrbox').textContent = 'Pairing server unreachable.';
    $('#pairstatus').textContent = 'Check the TV internet connection, then press New code. ('+(e.message||e)+')';
  }
}
async function pollPair(){
  try{
    const d = await pairing.poll();
    if (pairing.isPaired){
      clearInterval(pollTimer);
      addresses = pairing.paired.watch_addresses || {};
      address = pairing.paired.watch_address;
      document.querySelectorAll('#side button').forEach(b=>b.disabled=false);
      $('#layout').classList.remove('gated');
      header(); show('overview'); refresh();
    } else if (d.state === 'expired' || d.state === 'revoked'){
      clearInterval(pollTimer);
      enterGate('Code ' + d.state + ' — here is a fresh one.');
    } else if (pairing.session?.expires_at){
      const left = Math.max(0, Math.floor(pairing.session.expires_at - Date.now()/1000));
      const el = $('#pairstatus');
      if (el) el.textContent = 'Waiting for phone approval… code expires in ' +
        Math.floor(left/60) + ':' + String(left%60).padStart(2,'0') + ' · single-use';
    }
  }catch{ /* transient relay error: keep polling until expiry */ }
}

async function refresh(){
  try{
    chain = await gw('/status');
    $('#height').textContent = 'Top block height: ' + (chain.height ?? '—');
    $('#sync').textContent = pairing.isPaired
      ? 'Paired · watch-only · light client via gateway' : 'Not paired';
  }catch{ $('#sync').textContent = 'Gateway unreachable — check connection'; }
  // Gateway1/2/3 cross-check. Pairing/balance source stays gateway1;
  // a send REQUEST additionally requires the fresh value gate below.
  try{
    gatewayState = await probeAll(fetch.bind(window));
    if (gatewayState.warning) $('#sync').textContent = gatewayState.warning;
  }catch{ /* keep footer text; Node tab shows last state */ }
  if (pairing.isPaired && address){
    try{
      const d = await gw('/address/' + encodeURIComponent(address));
      portfolio = d;
      balanceSat = d.balanceSat ?? d.balance_sat ??
        (d.balanceKat != null ? Math.round(d.balanceKat*1e8) : null);
    }catch{ /* keep last */ }
  }
  header();
  if (section==='node' && pairing.isPaired) renderNode(false);
}
setInterval(()=>{ $('#clock').textContent =
  'Time (UTC): '+new Date().toISOString().slice(0,19).replace('T',', '); },1000);
setInterval(refresh, 30000);

function show(id){
  if (!pairing.isPaired) return;
  section = id;
  document.querySelectorAll('#side button[data-sec]').forEach(b =>
    b.classList.toggle('active', b.dataset.sec===id));
  ({overview:renderOverview, send:renderSend, tx:renderTx,
    contacts:renderContacts, node:()=>renderNode(true),
    miner:renderMiner}[id])();
  const first = $('#panel button, #panel input, #panel select, #panel textarea');
  if (first) first.focus();
}
// TV remote / keyboard navigation (unchanged from the Bytecoin GUI)
document.addEventListener('keydown', e => {
  const focusables = [...document.querySelectorAll(
    '#side button, #panel button, #panel input, #panel select, #panel textarea, header button')]
    .filter(el => el.offsetParent !== null && !el.disabled);
  const i = focusables.indexOf(document.activeElement);
  if (['ArrowDown','ArrowRight'].includes(e.key) && i >= 0){
    e.preventDefault(); (focusables[i+1]||focusables[0]).focus();
  } else if (['ArrowUp','ArrowLeft'].includes(e.key) && i >= 0){
    e.preventDefault(); (focusables[i-1]||focusables.at(-1)).focus();
  } else if (e.key === 'Escape' || (e.key === 'Backspace' &&
      !/INPUT|TEXTAREA/.test(document.activeElement.tagName))){
    const active = $('#side button.active'); if (active) active.focus();
  }
});

function legacyVaultNotice(){
  if (!localStorage.getItem('kat-tv-vault')) return '';
  return `<div class="card warn"><b>Old TV wallet vault detected.</b>
    This GUI no longer creates, imports or signs with a seed on the TV, and
    that vault is not used. If its seed is safely backed up on paper/phone,
    delete the TV copy:
    <button class="btn danger" id="delvault">Delete old TV vault</button></div>`;
}
function renderOverview(){
  const other = addresses.segwit && addresses.taproot
    ? `<p>SegWit: ${esc(addresses.segwit)}<br>Taproot: ${esc(addresses.taproot)}</p>
       <button class="btn alt" id="swapaddr">Show ${address===addresses.taproot?'SegWit':'Taproot'}</button>` : '';
  $('#panel').innerHTML = `<h2>Overview</h2>
  <div class="grid">
    <div class="card stat"><span class="lbl">Balance</span>
      <b>${balanceSat==null?'—':satToKat(balanceSat)+' KAT'}</b>testnet · watch-only</div>
    <div class="card stat"><span class="lbl">Block height</span>
      <b>${esc(chain?.height ?? '—')}</b>light node</div>
    <div class="card stat"><span class="lbl">Network</span>
      <b>KAT testnet</b>mainnet not live</div>
  </div>
  <div class="card"><b>Assets</b><div class="grid">
    ${buildAssetInventory(portfolio).map(c => `<div class="card stat">
      <span class="lbl">${esc(c.label)}</span>
      <b>${c.count==null?'UNKNOWN':esc(c.count)}</b>
      <span>${esc(c.detail)}</span>
      ${c.items.length?`<span>${c.items.slice(0,4).map(i=>esc(i.label)).join(' · ')}</span>`:''}
      </div>`).join('')}
  </div><p class="lbl">Protected UTXO assets (KATRUNES, Katordinals, KATLAS
  plots, characters, domains) are never spent as plain KAT. UNKNOWN means
  the gateway does not index that category here — not zero.</p></div>
  <div class="card"><b>Paired phone wallet</b>
    <p style="word-break:break-all">${esc(address)}</p>${other}
    <div class="qrbox small">${qrSvg(address,220)}</div>
    <button class="btn" id="ovcopy">Copy address</button>
    <button class="btn alt" id="ovrefresh">Refresh balance</button></div>
  ${legacyVaultNotice()}`;
  $('#ovcopy').onclick = () => $('#copy').click();
  $('#ovrefresh').onclick = refresh;
  if ($('#swapaddr')) $('#swapaddr').onclick = () => {
    address = address === addresses.taproot ? addresses.segwit : addresses.taproot;
    balanceSat = null; header(); renderOverview(); refresh(); };
  if ($('#delvault')) $('#delvault').onclick = () => {
    if (!confirm('Delete the old TV vault? Only do this if the seed is backed up elsewhere.')) return;
    localStorage.removeItem('kat-tv-vault');
    localStorage.removeItem('kat-tv-address');
    localStorage.removeItem('kat-tv-sent');
    renderOverview(); };
}
function renderSend(){
  const opts = contacts.list.map(c =>
    `<option value="${esc(c.address)}">${esc(c.label)}</option>`).join('');
  $('#panel').innerHTML = `<h2>Send</h2>
  <div class="card">This screen cannot sign. Fill this in, then
  <b>approve and sign on your paired phone</b>. Protected UTXO assets
  (KATRUNES, Katordinals, KATLAS plots, characters, domains
  .kat/.kom/.rom/.8ie) are never spent as plain KAT.</div>
  <label>Asset<select id="asset">${sendSelectorOptions().map(o =>
    `<option value="${o.value}">${esc(o.label)}${o.sendable?'':' — protected, phone-verified PSBT required'}</option>`).join('')}</select></label>
  <label id="asset-item-row" hidden>Item<select id="asset-item"></select></label>
  <label>Contact (optional)<select id="contact"><option value="">— manual address —</option>${opts}</select></label>
  <label>Destination tkat1… address<input id="dest" autocomplete="off"></label>
  <label>Amount (testnet KAT)<input id="amt" inputmode="decimal" placeholder="1.0"></label>
  <label>Fee rate (Katoshi/vB)<input id="fee" inputmode="decimal" value="1"></label>
  <button class="btn" id="send">Request phone approval</button>
  <button class="btn alt" id="cancelreq" style="display:none">Cancel request</button>
  <div id="msg"></div>`;
  $('#contact').onchange = e => { if (e.target.value) $('#dest').value = e.target.value; };
  const assetSel = $('#asset');
  const syncAsset = () => {
    const card = buildAssetInventory(portfolio).find(c => c.id === assetSel.value);
    const row = $('#asset-item-row'), item = $('#asset-item');
    const items = card?.items || [];
    row.hidden = !(assetSel.value !== 'kat' && items.length);
    item.innerHTML = items.map(i =>
      `<option value="${esc(i.id || i.label)}">${esc(i.label)}</option>`).join('');
    $('#amt').closest('label').firstChild.textContent =
      assetSel.value === 'katrunes' ? 'Amount (KatRunes) '
      : assetSel.value === 'kat' ? 'Amount (testnet KAT) ' : 'Amount (1 item) ';
  };
  assetSel.onchange = syncAsset; syncAsset();
  $('#cancelreq').onclick = () => { clearInterval(reqTimer);
    $('#msg').innerHTML = '<p>Cancelled on this screen. If it still shows on your phone, reject it there. Nothing signed.</p>';
    $('#cancelreq').style.display='none'; };
  $('#send').onclick = async () => {
    const asset = $('#asset').value;
    const gate = assertSendAllowed(asset);
    if (!gate.ok) return msg(gate.reason
      + ' Ask on your paired phone instead — this TV stays watch-only.');
    const dest = $('#dest').value.trim(), amt = Number($('#amt').value);
    const feeRate = Number($('#fee').value) || 1;
    const msg = t => $('#msg').innerHTML = `<p>${esc(t)}</p>`;
    if (!isTkatAddress(dest)) return msg('Enter a valid tkat1 destination (phone verifies checksum).');
    if (!(amt > 0)) return msg('Enter an amount above 0.');
    // Fresh re-probe immediately before the value action (never the
    // 30s poll): UNVERIFIED/fetch-fail/stale/disagreement blocks the
    // request; nothing is asked of the phone. TV stays watch-only.
    msg('Verifying gateways (witness-bound) before asking your phone…');
    try { gatewayState = await probeAll(fetch.bind(window)); }
    catch { gatewayState = null; }
    if (!gatewayState || !gatewayState.valueAuthorized)
      return msg('Blocked — gateway check failed: '
        + (gatewayState?.valueBlockReason || 'probe failed')
        + '. Nothing requested, nothing signed, nothing sent.');
    const item = $('#asset-item')?.value || '';
    const what = asset === 'katrunes'
      ? `${amt} KatRunes (${item || 'select on phone'})` : `${amt} testnet KAT`;
    if (!confirm(`Ask phone to send ${what} to\n${dest}\nFee rate ${feeRate} Katoshi/vB?`)) return;
    // detail is a phone-visible wire string; unit text kept until phone parsing confirmed.
    const detail = asset === 'katrunes'
      ? `Send ${amt} KATRUNES ${item} to ${dest} feeRate ${feeRate}sat/vB from ${address}`
      : `Send ${amt} tKAT to ${dest} feeRate ${feeRate}sat/vB from ${address}`;
    try{
      msg('Sending approval request to your paired phone…');
      const d = await pairing.requestSend(detail);
      $('#cancelreq').style.display = '';
      const deadline = Date.now() + 5*60000;
      clearInterval(reqTimer);
      reqTimer = setInterval(async () => {
        const left = deadline - Date.now();
        if (left <= 0){ clearInterval(reqTimer);
          return msg('Request expired — no phone answer. Nothing signed, nothing sent.'); }
        try{
          const st = await pairing.requestStatus(d.id);
          if (st.state === 'approved'){ clearInterval(reqTimer);
            msg('✓ Phone approved. Complete and sign on your phone; verify the txid there.'); refresh(); }
          else if (st.state === 'rejected' || st.state === 'expired'){
            clearInterval(reqTimer);
            msg('Phone ' + st.state + ' the request. Nothing signed, nothing sent.'); }
          else msg('📱 Waiting for phone approval… expires in ' +
            Math.floor(left/60000) + ':' + String(Math.floor(left/1000)%60).padStart(2,'0'));
        }catch{ /* keep polling */ }
      }, 3000);
    }catch(e){ msg('Request failed: ' + (e.message||e) + ' — nothing sent.'); }
  };
}
async function renderTx(){
  $('#panel').innerHTML = '<h2>Transactions</h2><p>Loading…</p>';
  let rows = [];
  try{
    const d = await gw('/address/' + encodeURIComponent(address));
    const raw = d.activity || d.transactions || d.history || [];
    rows = raw.map(t => `<tr><td>${esc(t.type||t.direction||'tx')}</td>
      <td>${esc(t.txid||t.hash||'')}</td>
      <td>${t.amountSat!=null?satToKat(t.amountSat)+' KAT':esc(t.amountKat??'')}</td></tr>`);
  }catch{ rows = ['<tr><td colspan="3">Gateway activity unavailable</td></tr>']; }
  $('#panel').innerHTML = `<h2>Transactions</h2><table>
    <tr><th>Type</th><th>Txid</th><th>Amount</th></tr>
    ${rows.join('')||'<tr><td colspan="3">No transactions yet</td></tr>'}</table>`;
}
function renderContacts(){
  const rows = contacts.list.map((c,i) => `<tr><td>${esc(c.label)}</td>
    <td>${esc(c.address)}</td>
    <td><button class="btn alt" data-send="${i}">Send</button>
    <button class="btn danger" data-del="${i}">Delete</button></td></tr>`).join('');
  $('#panel').innerHTML = `<h2>Contacts</h2>
  <table><tr><th>Label</th><th>Address</th><th></th></tr>
  ${rows||'<tr><td colspan="3">No contacts yet</td></tr>'}</table>
  <div style="text-align:right;margin-top:22px">
    <button class="btn" id="add">Add contact</button></div><div id="form"></div>`;
  $('#add').onclick = () => {
    $('#form').innerHTML = `<div class="card">
      <label>Label<input id="clabel"></label>
      <label>tkat1… address<input id="caddr"></label>
      <button class="btn" id="csave">Save contact</button><span id="cmsg"></span></div>`;
    $('#clabel').focus();
    $('#csave').onclick = () => {
      const label=$('#clabel').value.trim(), addr=$('#caddr').value.trim();
      if (!label || !isTkatAddress(addr)){
        $('#cmsg').textContent=' Enter a label and a tkat1 address (phone verifies checksum at send).'; return; }
      contacts.list = [...contacts.list, {label, address:addr}];
      renderContacts();
    };
  };
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const c=[...contacts.list]; c.splice(+b.dataset.del,1);
    contacts.list=c; renderContacts(); });
  document.querySelectorAll('[data-send]').forEach(b => b.onclick = () => {
    show('send'); $('#dest').value = contacts.list[+b.dataset.send].address; });
}
function renderNode(rerender=true){
  if (!rerender && section!=='node') return;
  const c = chain || {};
  $('#panel').innerHTML = `<h2>Node</h2>
  <div class="grid">
    <div class="card stat"><span class="lbl">Block height</span><b>${esc(c.height??'—')}</b></div>
    <div class="card stat"><span class="lbl">Peers (gateway node)</span><b>${esc(c.peers??'—')}</b></div>
    <div class="card stat"><span class="lbl">Mempool tx</span><b>${esc(c.mempoolTx??c.mempool??'—')}</b></div>
    <div class="card stat"><span class="lbl">Inscriptions</span><b>${esc(c.inscriptionCount??c.inscriptions??'—')}</b></div>
  </div>
  <div class="card"><b>Gateways</b> (testnet — pairing/balance use gateway1;
  send requests require both RAK witnesses VERIFIED and bound to it)
  ${gatewayState ? (gatewayState.warning
    ? `<p class="gwwarn">${esc(gatewayState.warning)}</p>`
    : `<p>${esc(gatewayState.summary || '')}</p>`) +
    gatewayState.probes.map(p =>
      `<p class="gwlist">${esc(formatRow(p))}</p>`).join('')
    : '<p>Checking gateway1/2/3…</p>'}
  <p class="lbl">1 KAT = 100,000,000 Katoshi (display unit only).
  RAK gateway2/3 indexers are DEGRADED PARITY — partial, not complete.</p></div>
  <div class="card">This TV/console is a <b>light client</b>: it reads chain
  state from the KAT gateway and is not a P2P peer — it does not relay or
  validate blocks, and light screens do not keep the chain up alone.
  For a real full node, run the Pi edition
  (<a href="https://github.com/RTBNXH/KAT-Lite-Pi-Node">KAT-Lite-Pi-Node</a>).
  <p><button class="btn" id="nrefresh">Refresh now</button></p></div>`;
  $('#nrefresh').onclick = refresh;
}
function renderMiner(){
  $('#panel').innerHTML = `<h2>Miner</h2>
  <div class="card warn"><b>Honest labels.</b> Stock <b>PS4 browser =
  viewer only</b> (no WebAssembly/JIT mining). <b>Xbox Edge</b> can run the
  opt-in browser miner. A TV browser will not pretend to hash here.</div>
  <div class="card"><b>Mining payout address (paired phone wallet)</b>
  <p style="word-break:break-all">${esc(address)}</p>
  <p>Use this as payout on the Pi miner or the legacy opt-in browser
  pool/solo miner (<a href="wallet/tv.html">wallet/tv.html</a>), then watch
  the balance here. Mining is opt-in, never automatic.</p>
  <button class="btn" id="mcopy">Copy payout address</button></div>`;
  $('#mcopy').onclick = () => $('#copy').click();
}

setTimeout(()=>$('#splash').classList.add('hide'), 1600);
header(); refresh();
(async () => {
  // Returning screen: relay must confirm the saved session before unlock.
  if (pairing.restore()){
    try{ await pairing.poll(true); }catch{}
    if (pairing.isPaired){
      addresses = pairing.paired.watch_addresses || {};
      address = pairing.paired.watch_address;
      document.querySelectorAll('#side button').forEach(b=>b.disabled=false);
      header(); show('overview'); refresh(); return;
    }
  }
  enterGate();
})();

// ---- KAT-2026-071 signed update refresh notice (banner only) ----
// Watch-only: never downloads/installs/refreshes by itself, never asks for a
// seed. Unconfigured (empty URL/key, the shipped default until Ivan pins the
// release key) or offline => silent, no banner, no network call.
const TV_VERSION = '0.1.0'; // bump per TV release; compared to manifest
const UPDATE_CFG = Object.assign({ manifestUrl: '', trustedPubkeyHex: '',
  channel: 'stable' }, window.KAT_UPDATE_CONFIG || {});
(async () => {
  let state = {};
  try { state = JSON.parse(localStorage.getItem('kat-tv-update-state')) || {}; } catch {}
  const save = st => { try {
    localStorage.setItem('kat-tv-update-state', JSON.stringify(st)); } catch {} };
  const r = await checkForUpdate({ ...UPDATE_CFG, state,
    currentVersion: TV_VERSION, surface: 'tv', network: 'kat-testnet' });
  save(r.state || state);
  if (!r.notify) return;
  const bar = $('#update-banner');
  bar.className = r.consensusCritical ? 'consensus' : '';
  const msg = document.createElement('span');
  msg.textContent = `Update available: v${r.currentVersion} → v${r.availableVersion}` +
    (r.consensusCritical ? ' — CONSENSUS release, review carefully' : '') +
    `. ${r.releaseNotes} Rollback: v${r.rollbackVersion}. ` +
    'Approve on your phone/desktop, then refresh this screen. ' +
    'Nothing installs automatically.';
  bar.append(msg);
  const mk = (label, fn) => { const b = document.createElement('button');
    b.textContent = label; b.onclick = () => { save(fn(r.state || state));
      bar.hidden = true; }; bar.append(b); return b; };
  mk('Remind me later', st => remindLater(st));
  mk('Skip this version', st => skipVersion(st, r.availableVersion));
  bar.hidden = false;
})();
