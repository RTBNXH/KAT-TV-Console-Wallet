import { generateMnemonic, validateMnemonic, createSignerFromMnemonic,
  encryptVault, decryptVault, decodeTaproot, selectCoins, signTransfer,
  transferVsize, satToKat } from './lib/kat.mjs';

const GW = 'https://gateway.8ie8ieengine.xyz';
const $ = (s, r=document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get vault(){ try{return JSON.parse(localStorage.getItem('kat-tv-vault'))}catch{return null} },
  set vault(v){ v ? localStorage.setItem('kat-tv-vault', JSON.stringify(v))
                   : localStorage.removeItem('kat-tv-vault') },
  get contacts(){ try{return JSON.parse(localStorage.getItem('kat-tv-contacts'))||[]}catch{return[]} },
  set contacts(v){ localStorage.setItem('kat-tv-contacts', JSON.stringify(v)) },
  get sent(){ try{return JSON.parse(localStorage.getItem('kat-tv-sent'))||[]}catch{return[]} },
  set sent(v){ localStorage.setItem('kat-tv-sent', JSON.stringify(v.slice(0,100))) },
};
let address = localStorage.getItem('kat-tv-address') || '';
let balanceSat = null, chain = null, section = 'overview';

const SECTIONS = [
  ['overview','⌂','Overview'],['send','➤','Send KAT'],
  ['tx','☰','Transactions'],['contacts','👤','Contacts'],
  ['node','⬢','Node'],['miner','⛏','Miner']];
$('#side').innerHTML = SECTIONS.map(([id,ico,label]) =>
  `<button data-sec="${id}"><span class="ico">${ico}</span>${label}</button>`).join('');
document.querySelectorAll('#side button').forEach(b =>
  b.onclick = () => show(b.dataset.sec));

function header(){
  $('#address').textContent = address || 'No wallet yet — create or import in Overview';
  $('#balance').textContent = balanceSat == null ? '—' : satToKat(balanceSat);
}
$('#copy').onclick = async () => {
  if (!address) return;
  try{ await navigator.clipboard.writeText(address); $('#copy').textContent='Copied ✓'; }
  catch{ $('#copy').textContent = address; }
  setTimeout(()=>$('#copy').textContent='Copy address',2000);
};
async function gw(path, opts){
  const r = await fetch(GW+path, opts);
  if (!r.ok) throw new Error('Gateway HTTP '+r.status);
  return r.json();
}
async function refresh(){
  try{
    chain = await gw('/status');
    const h = chain.height ?? chain.blocks ?? chain.tipHeight;
    $('#height').textContent = 'Top block height: ' + (h ?? '—');
    $('#sync').textContent = 'Wallet synchronized (light client via gateway)';
  }catch{ $('#sync').textContent = 'Gateway unreachable — check connection'; }
  if (address){
    try{
      const d = await gw('/address/'+encodeURIComponent(address));
      balanceSat = d.balanceSat ?? d.balance_sat ??
        (d.balanceKat != null ? Math.round(d.balanceKat*1e8) : null);
    }catch{ /* keep last */ }
  }
  header();
  if (section==='node') renderNode(false);
}
setInterval(()=>{ $('#clock').textContent =
  'Time (UTC): '+new Date().toISOString().slice(0,19).replace('T',', '); },1000);
setInterval(refresh, 30000);

function show(id){
  section = id;
  document.querySelectorAll('#side button').forEach(b =>
    b.classList.toggle('active', b.dataset.sec===id));
  ({overview:renderOverview, send:renderSend, tx:renderTx,
    contacts:renderContacts, node:()=>renderNode(true),
    miner:renderMiner}[id])();
  const first = $('#panel button, #panel input, #panel select, #panel textarea');
  if (first) first.focus();
}
// TV remote / keyboard spatial-ish navigation
document.addEventListener('keydown', e => {
  const focusables = [...document.querySelectorAll(
    '#side button, #panel button, #panel input, #panel select, #panel textarea, header button')]
    .filter(el => el.offsetParent !== null);
  const i = focusables.indexOf(document.activeElement);
  if (['ArrowDown','ArrowRight'].includes(e.key) && i >= 0){
    e.preventDefault(); (focusables[i+1]||focusables[0]).focus();
  } else if (['ArrowUp','ArrowLeft'].includes(e.key) && i >= 0){
    e.preventDefault(); (focusables[i-1]||focusables.at(-1)).focus();
  } else if (e.key === 'Escape' || e.key === 'Backspace' &&
      !/INPUT|TEXTAREA/.test(document.activeElement.tagName)){
    const active = $('#side button.active'); if (active) active.focus();
  }
});

function renderOverview(){
  $('#panel').innerHTML = `<h2>Overview</h2>
  <div class="grid">
    <div class="card stat"><span class="lbl">Balance</span>
      <b>${balanceSat==null?'—':satToKat(balanceSat)+' KAT'}</b>testnet</div>
    <div class="card stat"><span class="lbl">Block height</span>
      <b>${esc(chain?.height ?? chain?.blocks ?? '—')}</b>light node</div>
    <div class="card stat"><span class="lbl">Network</span>
      <b>KAT testnet</b>mainnet not live</div>
  </div>
  ${address ? `<div class="card"><b>Receive address</b><p style="word-break:break-all">${esc(address)}</p>
    <button class="btn" id="ovcopy">Copy address</button>
    <button class="btn alt" id="ovrefresh">Refresh balance</button></div>`
  : `<div class="card warn"><b>No wallet on this TV yet.</b>
     Create one here, or import your 12/24-word seed. The seed is stored only
     as an encrypted vault in this browser — never sent anywhere.
     <p>⚠ Anyone with the TV remote + your password can spend. For big
     screens you don't control, prefer the watch-only pairing page
     (<a href="wallet/tv.html">wallet/tv.html</a>).</p></div>`}
  <div class="card"><h3>${store.vault?'Replace wallet':'Create / import wallet'}</h3>
    <button class="btn" id="create">Create new wallet</button>
    <label>Or import seed phrase<textarea id="seed" rows="3"
      placeholder="12 or 24 words" autocomplete="off"></textarea></label>
    <label>Wallet password (min 8 chars)<input id="pw" type="password"></label>
    <button class="btn alt" id="import">Import seed</button>
    <div id="ovmsg"></div></div>`;
  const msg = t => $('#ovmsg').innerHTML = `<p>${esc(t)}</p>`;
  if ($('#ovcopy')) $('#ovcopy').onclick = () => $('#copy').click();
  if ($('#ovrefresh')) $('#ovrefresh').onclick = refresh;
  $('#create').onclick = async () => {
    const pw = $('#pw').value;
    if (pw.length < 8) return msg('Set a password (min 8 chars) first, then Create.');
    const seed = await generateMnemonic(128);
    await saveWallet(seed, pw);
    $('#panel').innerHTML = `<h2>Write down your seed</h2>
      <p>Paper only. Anyone with these words owns the wallet. It will not be shown again.</p>
      <div class="seed">${esc(seed)}</div>
      <p>Address: ${esc(address)}</p>
      <button class="btn" id="done">I wrote it down</button>`;
    $('#done').onclick = () => show('overview'); $('#done').focus();
  };
  $('#import').onclick = async () => {
    const seed = $('#seed').value.trim(), pw = $('#pw').value;
    if (pw.length < 8) return msg('Password min 8 chars.');
    if (!await validateMnemonic(seed)) return msg('Invalid seed phrase (checksum).');
    await saveWallet(seed, pw); msg('Wallet imported: '+address); refresh();
  };
}
async function saveWallet(seed, pw){
  const signer = await createSignerFromMnemonic(seed);
  address = signer.address; signer.destroy?.();
  store.vault = await encryptVault(pw, { mnemonic: seed });
  localStorage.setItem('kat-tv-address', address);
  header();
}
function renderSend(){
  const opts = store.contacts.map(c =>
    `<option value="${esc(c.address)}">${esc(c.label)}</option>`).join('');
  $('#panel').innerHTML = `<h2>Send KAT</h2>
  ${address?'':'<div class="card warn">Create/import a wallet in Overview first.</div>'}
  <label>Contact (optional)<select id="contact"><option value="">— manual address —</option>${opts}</select></label>
  <label>Destination tkat1p… address<input id="dest" autocomplete="off"></label>
  <label>Amount (testnet KAT)<input id="amt" inputmode="decimal" placeholder="1.0"></label>
  <label>Fee rate (sat/vB)<input id="fee" inputmode="decimal" value="1"></label>
  <label>Wallet password<input id="pw" type="password"></label>
  <button class="btn" id="send">Review &amp; send</button><div id="msg"></div>`;
  $('#contact').onchange = e => { if (e.target.value) $('#dest').value = e.target.value; };
  $('#send').onclick = async () => {
    const dest = $('#dest').value.trim(), amt = Number($('#amt').value);
    const feeRate = Number($('#fee').value)||1, pw = $('#pw').value;
    const msg = t => $('#msg').innerHTML = `<p>${esc(t)}</p>`;
    if (!decodeTaproot(dest,'tkat')) return msg('Invalid tkat1p destination address.');
    const amountSat = Math.round(amt*1e8);
    if (!(amountSat >= 330)) return msg('Amount too small (min 330 sat).');
    if (!confirm(`Send ${amt} testnet KAT to\n${dest}\nFee rate ${feeRate} sat/vB?`)) return;
    try{
      msg('Unlocking & signing locally…');
      const { mnemonic } = await decryptVault(pw, store.vault);
      const signer = await createSignerFromMnemonic(mnemonic);
      const d = await gw('/address/'+encodeURIComponent(signer.address)+'?utxo_limit=500');
      const sel = selectCoins(d.utxos||[], { targetSat: amountSat,
        feeSatFor:(n,ch)=>Math.ceil(transferVsize(n,ch?2:1)*feeRate) });
      if (!sel.ok) throw new Error(sel.detail||'Insufficient spendable balance');
      const outputs = [{address:dest, amountSat, role:'destination'}];
      if (sel.changeSat>0) outputs.push({address:signer.address, amountSat:sel.changeSat, role:'change'});
      const signed = await signTransfer({ version:3, chainId:'kat-testnet',
        feeSat:sel.feeSat, transfer:{destination:dest,amountSat},
        inputs:sel.inputs, outputs }, signer);
      signer.destroy?.();
      const body = await gw('/api/tx/broadcast', { method:'POST',
        headers:{'content-type':'application/json'},
        body: JSON.stringify({ txHex: signed.txHex }) });
      const txid = body.txid || signed.txid;
      store.sent = [{txid, dest, amountSat, feeSat:sel.feeSat, at:Date.now()}, ...store.sent];
      msg('Broadcast ✓ txid '+txid); refresh();
    }catch(e){ msg('Failed: '+(e.message||e)); }
  };
}
async function renderTx(){
  $('#panel').innerHTML = '<h2>Transactions</h2><p>Loading…</p>';
  let rows = store.sent.map(t => `<tr><td>Sent (this TV)</td>
    <td>${esc(t.txid)}</td><td>-${satToKat(t.amountSat)} KAT</td></tr>`);
  if (address){
    try{
      const d = await gw('/address/'+encodeURIComponent(address));
      const raw = d.activity || d.transactions || d.history || [];
      rows = rows.concat(raw.map(t => `<tr><td>${esc(t.type||t.direction||'tx')}</td>
        <td>${esc(t.txid||t.hash||'')}</td>
        <td>${t.amountSat!=null?satToKat(t.amountSat)+' KAT':esc(t.amountKat??'')}</td></tr>`));
    }catch{ rows.push('<tr><td colspan="3">Gateway activity unavailable</td></tr>'); }
  }
  $('#panel').innerHTML = `<h2>Transactions</h2><table>
    <tr><th>Type</th><th>Txid</th><th>Amount</th></tr>
    ${rows.join('')||'<tr><td colspan="3">No transactions yet</td></tr>'}</table>`;
}
function renderContacts(){
  const rows = store.contacts.map((c,i) => `<tr><td>${esc(c.label)}</td>
    <td>${esc(c.address)}</td>
    <td><button class="btn alt" data-send="${i}">Send</button>
    <button class="btn danger" data-del="${i}">Delete</button></td></tr>`).join('');
  $('#panel').innerHTML = `<h2>Contacts</h2>
  <table><tr><th>Label</th><th>Address</th><th></th></tr>
  ${rows||'<tr><td colspan="3">No contacts yet</td></tr>'}</table>
  <div style="text-align:right;margin-top:22px">
    <button class="btn" id="add">Add contact</button></div>
  <div id="form"></div>`;
  $('#add').onclick = () => {
    $('#form').innerHTML = `<div class="card">
      <label>Label<input id="clabel"></label>
      <label>tkat1p… address<input id="caddr"></label>
      <button class="btn" id="csave">Save contact</button><span id="cmsg"></span></div>`;
    $('#clabel').focus();
    $('#csave').onclick = () => {
      const label=$('#clabel').value.trim(), addr=$('#caddr').value.trim();
      if (!label || !decodeTaproot(addr,'tkat')){
        $('#cmsg').textContent=' Enter a label and a valid tkat1p address.'; return; }
      store.contacts = [...store.contacts, {label, address:addr}];
      renderContacts();
    };
  };
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const c=[...store.contacts]; c.splice(+b.dataset.del,1);
    store.contacts=c; renderContacts(); });
  document.querySelectorAll('[data-send]').forEach(b => b.onclick = () => {
    show('send'); $('#dest').value = store.contacts[+b.dataset.send].address; });
}
function renderNode(rerender=true){
  if (!rerender && section!=='node') return;
  const c = chain || {};
  $('#panel').innerHTML = `<h2>Node</h2>
  <div class="grid">
    <div class="card stat"><span class="lbl">Block height</span><b>${esc(c.height??c.blocks??'—')}</b></div>
    <div class="card stat"><span class="lbl">Peers (gateway)</span><b>${esc(c.peers??'—')}</b></div>
    <div class="card stat"><span class="lbl">Mempool</span><b>${esc(c.mempool??'—')}</b></div>
    <div class="card stat"><span class="lbl">Inscriptions</span><b>${esc(c.inscriptions??'—')}</b></div>
  </div>
  <div class="card">This TV is a <b>light client</b>: it reads chain state from
  the KAT gateway and is not a P2P peer — it does not relay or validate blocks.
  For a real full node, run the Pi edition
  (<a href="https://github.com/RTBNXH/KAT-Lite-Pi-Node">KAT-Lite-Pi-Node</a>),
  which syncs headers/blocks and mines RandomX.
  <p><button class="btn" id="nrefresh">Refresh now</button></p></div>`;
  $('#nrefresh').onclick = refresh;
}
function renderMiner(){
  $('#panel').innerHTML = `<h2>Miner</h2>
  <div class="card warn"><b>No fake mining.</b> A TV/console browser cannot
  mine KAT RandomX effectively, and this page will not pretend to hash.
  Real mining runs on the Pi node edition
  (<a href="https://github.com/RTBNXH/KAT-Lite-Pi-Node">KAT-Lite-Pi-Node</a>) —
  proven finding real testnet blocks at ~5 H/s.</div>
  <div class="card"><b>Mining payout address (this TV wallet)</b>
  <p style="word-break:break-all">${esc(address||'Create a wallet in Overview first')}</p>
  <p>Use this address as the payout on your Pi miner, then watch the balance
  here. Legacy browser pool/solo miner page: <a href="wallet/tv.html">wallet/tv.html</a>
  (opt-in, warmup can take ~2 minutes on TV hardware).</p>
  <button class="btn" id="mcopy">Copy payout address</button></div>`;
  $('#mcopy').onclick = () => $('#copy').click();
}
setTimeout(()=>$('#splash').classList.add('hide'), 1600);
header(); show('overview'); refresh();
