// Two browsers connected straight to each other (WebRTC), found by a short code. Only finding each
// other goes over a server: PeerJS's free public one, spoken to with the same few messages their
// library uses. It sees the code and both network addresses, never the match itself.

const SERVER = 'wss://0.peerjs.com/peerjs';
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] }; // tells each browser its own address; nothing passes the data on when two networks refuse each other
const FULL = '{"t":"full"}';
const idOf = (code) => `cubelab-match-${code.toLowerCase()}`;
const label = () => `dc_${token()}`, token = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(36)).join('');
export class NetError extends Error { constructor(why) { super(why); this.why = why; } } // 'offline' | 'taken' | 'nobody' | 'full' | 'blocked'

// the line to the meeting server; stays open so the host can be found again after a drop
function line(id, { message, lost }, server) {
  const key = token(); let ws = null, beat = 0, shut = false, up = false;
  const open = () => new Promise((ok, no) => {
    ws = new WebSocket(`${server}?key=peerjs&id=${id}&token=${key}&version=1.5.4`); const late = setTimeout(() => { no(new NetError('offline')); ws.close(); }, 12000);
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'OPEN') { clearTimeout(late); up = true; clearInterval(beat); beat = setInterval(() => { if (ws.readyState === 1) ws.send('{"type":"HEARTBEAT"}'); }, 5000); ok(); } else if (m.type === 'ID-TAKEN') { clearTimeout(late); no(new NetError('taken')); } else if (m.type === 'ERROR' || m.type === 'INVALID-KEY') { clearTimeout(late); no(new NetError('offline')); } else message(m);
    };
    ws.onclose = () => { clearInterval(beat); clearTimeout(late); no(new NetError('offline')); if (up && !shut) { up = false; setTimeout(() => { if (!shut) open().catch(() => lost && lost()); }, 3000); } };
  });
  return { open, send: (type, dst, payload) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type, dst, payload })); }, close() { shut = true; clearInterval(beat); if (ws) ws.close(); } };
}

// one connection to one other browser; the server only passes on messages with exactly these fields
function pipe(sig, dst, cid, { open, data, closed }) {
  const pc = new RTCPeerConnection(ICE), early = []; let dc = null, done = false, was = false, grace = 0;
  const end = () => { if (done) return; done = true; clearTimeout(grace); try { pc.close(); } catch { /* gone */ } closed(was); };
  const take = (ch) => { dc = ch; dc.onopen = () => { was = true; open(); }; dc.onmessage = (e) => data(e.data); dc.onclose = end; };
  pc.onicecandidate = (e) => { if (e.candidate) sig.send('CANDIDATE', dst, { candidate: e.candidate.toJSON(), type: 'data', connectionId: cid }); };
  pc.onconnectionstatechange = () => { clearTimeout(grace); if (pc.connectionState === 'failed') end(); else if (pc.connectionState === 'disconnected') grace = setTimeout(end, 8000); };
  pc.ondatachannel = (e) => take(e.channel);
  const remote = async (sdp) => { await pc.setRemoteDescription(sdp); for (const c of early.splice(0)) pc.addIceCandidate(c).catch(() => {}); };
  return {
    cid, dst, get live() { return was && !done; },
    async call() { take(pc.createDataChannel('match')); await pc.setLocalDescription(await pc.createOffer()); sig.send('OFFER', dst, { sdp: pc.localDescription.toJSON(), type: 'data', connectionId: cid, label: cid, browser: 'chrome', reliable: true, serialization: 'raw' }); },
    async answer(sdp) { await remote(sdp); await pc.setLocalDescription(await pc.createAnswer()); sig.send('ANSWER', dst, { sdp: pc.localDescription.toJSON(), type: 'data', connectionId: cid, browser: 'chrome' }); },
    remote, candidate(c) { if (pc.remoteDescription) pc.addIceCandidate(c).catch(() => {}); else if (early.length < 60) early.push(c); },
    send: (text) => { if (dc && dc.readyState === 'open') dc.send(text); }, end,
  };
}

/** Wait for someone under this code. on: { open(), data(text), closed() }. One player at a time; after a drop the code works again. */
export async function host(code, on, server = SERVER) {
  let p = null, wait = 0, extra = null;
  const sig = line(idOf(code), { lost: on.lost, message(m) {
    const x = m.payload || {}, cid = x.connectionId;
    if (m.type === 'OFFER' && x.sdp && m.src) {
      if (p && p.live) { // someone else with the code: say it's full
        if (extra) extra.end(); const me = extra = pipe(sig, m.src, cid, { open: () => { me.send(FULL); setTimeout(me.end, 1500); }, data() {}, closed() { if (extra === me) extra = null; } }); me.answer(x.sdp).catch(me.end); return;
      }
      if (p) p.end();
      const me = p = pipe(sig, m.src, cid, { open: () => { clearTimeout(wait); on.open(); }, data: on.data, closed: (was) => { if (p === me) p = null; if (was) on.closed(); } });
      clearTimeout(wait); wait = setTimeout(() => { if (p === me && !me.live) me.end(); }, 20000);
      me.answer(x.sdp).catch(me.end);
    } else if (m.type === 'CANDIDATE' && x.candidate) for (const q of [p, extra]) if (q && q.cid === cid) q.candidate(x.candidate);
  } }, server);
  try { await sig.open(); } catch (e) { sig.close(); throw e; }
  return { send: (t) => p && p.send(t), close() { if (p) p.end(); sig.close(); } };
}

/** Join the match with this code. Resolves when connected; throws a NetError. */
export async function join(code, on, server = SERVER) {
  const dst = idOf(code), cid = label(); let p = null, fail = null;
  const sig = line(`cubelab-guest-${token()}`, { message(m) {
    const x = m.payload || {};
    if (m.type === 'EXPIRE') { if (fail) fail('nobody'); } else if (x.connectionId !== cid || !p) return;
    else if (m.type === 'ANSWER' && x.sdp) p.remote(x.sdp).catch(() => fail && fail('blocked')); else if (m.type === 'CANDIDATE' && x.candidate) p.candidate(x.candidate);
  } }, server);
  try {
    await sig.open();
    await new Promise((ok, no) => {
      const late = setTimeout(() => fail && fail('blocked'), 20000); fail = (why) => { fail = null; clearTimeout(late); no(new NetError(why)); };
      // the host speaks first, so its first message settles it: in, or full
      const data = (t) => { if (fail && t === FULL) { fail('full'); return; } if (fail) { fail = null; clearTimeout(late); ok(); on.open(); } on.data(t); };
      p = pipe(sig, dst, cid, { open() {}, data, closed: (was) => { if (fail) fail('blocked'); else if (was) { sig.close(); on.closed(); } } });
      p.call().catch(() => fail && fail('blocked'));
    });
  } catch (e) { if (p) p.end(); sig.close(); throw e; }
  return { send: (t) => p.send(t), close() { p.end(); sig.close(); } };
}
