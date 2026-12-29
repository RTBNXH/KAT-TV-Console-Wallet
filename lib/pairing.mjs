// Watch-only pairing client. The TV holds only a relay session token and
// public watch addresses. No seed, private key, password or signing here.
export const PAIR_KEY = 'kat_tv_pair_v2';
export function createPairing({ gw, fetchFn, storage, now = () => Date.now() }) {
  let session = null; // {session_id, tv_token, code, pair_url, expires_at}
  let paired = null;  // {watch_address, watch_addresses, wallet_label, address_type}
  async function req(path, opts = {}) {
    const r = await fetchFn(gw + path, opts);
    let body = null; try { body = await r.json(); } catch {}
    if (!r.ok) throw new Error((body && body.error) || ('Gateway HTTP ' + r.status));
    return body;
  }
  const tvHeaders = () => ({ 'X-TV-Token': session.tv_token });
  return {
    get session() { return session; },
    get paired() { return paired; },
    get isPaired() { return !!(paired && (paired.watch_address ||
      paired.watch_addresses?.taproot || paired.watch_addresses?.segwit)); },
    codeExpired() { return !session || now() / 1000 >= session.expires_at; },
    async create(deviceName = 'KAT TV / Console') {
      paired = null;
      session = await req('/api/pair/create', { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ device_name: deviceName }) });
      if (!session.code || !session.pair_url || !session.tv_token)
        throw new Error('Pairing server returned an incomplete session');
      return session;
    },
    async poll(force = false) {
      if (!session) return { state: 'none' };
      // Code expiry only gates an unpaired code; a paired session is
      // judged by the relay (restore passes force to ask the relay).
      if (!paired && !force && this.codeExpired()) return { state: 'expired' };
      const d = await req('/api/pair/status?session_id=' +
        encodeURIComponent(session.session_id), { headers: tvHeaders() });
      if (d.state === 'paired') {
        const w = d.watch || {};
        const addr = w.watch_address || w.watch_addresses?.taproot ||
          w.watch_addresses?.segwit;
        if (!addr) return { state: 'paired_no_address' }; // never show placeholder as wallet
        paired = { ...w, watch_address: addr };
        session = { ...session, code: null, pair_url: null }; // single-use code spent
        storage.setItem(PAIR_KEY, JSON.stringify({
          session_id: session.session_id, tv_token: session.tv_token,
          expires_at: session.expires_at }));
      } else if (d.state === 'expired' || d.state === 'revoked') {
        paired = null; storage.removeItem(PAIR_KEY);
      }
      return d;
    },
    restore() {
      try { const s = JSON.parse(storage.getItem(PAIR_KEY) || 'null');
        if (s?.session_id && s?.tv_token) { session = s; return true; } } catch {}
      return false;
    },
    async revoke() {
      const s = session; paired = null; session = null;
      storage.removeItem(PAIR_KEY);
      if (s) await req('/api/pair/revoke', { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ session_id: s.session_id, token: s.tv_token }) })
        .catch(() => {}); // local disconnect stands even if relay is down
    },
    async requestSend(detail) {
      if (!this.isPaired) throw new Error('Pair your phone first');
      return req('/api/pair/request', { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ session_id: session.session_id,
          token: session.tv_token, action: 'send',
          detail: String(detail).slice(0, 200) }) });
    },
    async requestStatus(id) {
      return req('/api/pair/request/status?session_id=' +
        encodeURIComponent(session.session_id) + '&id=' +
        encodeURIComponent(id), { headers: tvHeaders() });
    },
  };
}
export const satToKat = sat => (Number(sat) / 1e8).toFixed(8).replace(/\.?0+$/, '') || '0';
export const isTkatAddress = a =>
  /^tkat1[qp][a-z0-9]{38,}$/.test(String(a || '').trim());
