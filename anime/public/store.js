// 본 애니, 평점, 한줄평, 친구 추천 저장소.
// 세 가지 방식 중 하나로 동작합니다: claude.ai 페이지는 공유 DB, 배포한 사이트는 모임 서버(worker.js),
// 서버가 없는 곳(GitHub Pages 등)은 이 브라우저의 localStorage. 이때 친구와는 내 목록을 담은 링크를 주고받고,
// 둘 다 사이트를 열어 두면 PeerJS로 직접 연결해 바뀐 내용을 5초마다 보냅니다.
// 한 사람의 기록은 문서 하나에 모으고, 각자 자기 문서만 고칠 수 있습니다: reviews/<사용자 id> = {
//   n: 별명,
//   r: { 작품id: { s: 별점(0이면 별점 없이 봤어요), t: 한줄평, at: 시각 } },
//   o: { '받는사람~작품id': { to: 받는 사람 id 또는 'all', id: 작품id, m: 한마디, at: 시각 } },
//   d: { '보낸사람~작품id': 숨긴 시각 }
// }
const Store = (() => {
  const KEY = 'anime-reviews', known = new Set(ANIME.map(a => a.id));
  let db, user, me = null, queue = Promise.resolve();

  // 다른 사람이 쓴 데이터는 믿지 않고 형식을 확인합니다.
  const obj = v => v && typeof v === 'object' ? v : {};
  const text = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  const person = (uid, body) => ({
    uid, mine: uid === me, nick: text(body?.n, 12),
    reviews: Object.entries(obj(body?.r))
      .filter(([id, v]) => known.has(id) && v && Number.isInteger(v.s) && v.s >= 0 && v.s <= 5)
      .map(([id, v]) => ({ uid, id, s: v.s, t: text(v.t, 60), at: Number(v.at) || 0, mine: uid === me })),
    sent: Object.entries(obj(body?.o))
      .filter(([, v]) => v && known.has(v.id) && typeof v.to === 'string')
      .map(([key, v]) => ({ key, from: uid, to: v.to, id: v.id, m: text(v.m, 60), at: Number(v.at) || 0 })),
    hidden: new Set(Object.entries(obj(body?.d)).filter(([, v]) => v).map(([k]) => k)),
  });
  const readLocal = () => { try { return obj(JSON.parse(localStorage.getItem(KEY))); } catch { return {}; } };

  // ----- 서버 없이: 내 목록을 링크에 담아 주고받기 -----
  const FRIENDS = 'anime-friends';
  const readFriends = () => { try { return obj(JSON.parse(localStorage.getItem(FRIENDS))); } catch { return {}; } };
  const isId = v => typeof v === 'string' && /^p[a-z0-9]{12}$/.test(v);
  async function pipe(bytes, stream, max = 300_000) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), parts = [];
    for (let size = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > max) { reader.cancel(); throw new Error('too big'); }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }
  async function pack(data) {
    const bytes = await pipe(new TextEncoder().encode(JSON.stringify(data)), new CompressionStream('deflate-raw'));
    return btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function unpack(text) {
    const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate-raw'))));
  }
  async function startLocal(onData, onState) {
    me = readLocal().i;
    if (!isId(me)) me = `p${Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join('')}`;
    const NOTE = '기록은 이 브라우저에 저장됩니다. 별명을 정하고 내 목록 링크를 보내면 친구가 됩니다. 둘 다 이 사이트를 열어 두면 바뀐 기록이 5초 안에 자동으로 전해집니다.';
    let notice = '', card = null, last = null;
    const push = async () => {
      const body = readLocal(), mine = person(me, body);
      onData([mine, ...Object.entries(readFriends()).filter(([id, b]) => isId(id) && id !== me && !b?.x).map(([id, b]) => person(id, b))]);
      const state = { local: true, shared: true, canWrite: true, admin: true, note: notice || NOTE, online: online(), link: last };
      onState(state);
      if (!mine.nick) return;
      try {
        card = { i: me, n: mine.nick, u: Date.now(), r: mine.reviews.map(r => [r.id, r.s, r.t, Math.round(r.at / 1000)]), o: mine.sent.map(s => [s.to, s.id, s.m, Math.round(s.at / 1000)]) };
        connect(); sync();
        last = `${location.href.replace(/[?#].*/, '')}#p=${await pack(card)}`;
        onState({ ...state, online: online(), link: last });
      } catch { /* 압축을 지원하지 않는 브라우저에서는 링크를 만들지 않습니다 */ }
    };
    Store.save = async patch => {
      const body = { ...readLocal(), i: me };
      for (const [k, v] of Object.entries(patch)) body[k] = v && typeof v === 'object' ? { ...obj(body[k]), ...v } : v;
      localStorage.setItem(KEY, JSON.stringify(body));
      push();
    };
    Store.manage = async (action, uid) => {
      const all = readFriends();
      all[uid] = { x: 1 };  // 지운 친구가 자동 연결로 되살아나지 않게 표시만 남깁니다.
      links.get(uid)?.conn.close();
      localStorage.setItem(FRIENDS, JSON.stringify(all));
      push();
    };
    // 받은 목록을 확인해 저장합니다. 저장했으면 true.
    const accept = (c, all = readFriends()) => {
      if (!isId(c?.i) || !Array.isArray(c.r) || !Array.isArray(c.o)) throw new Error('shape');
      const at = Number(c.u) || 0;
      if (c.i === me || (all[c.i]?.u || 0) > at) return false;
      all[c.i] = { n: text(c.n, 12), u: Math.min(at, Date.now() + 60_000), r: Object.fromEntries(c.r.map(([id, s, t, at]) => [id, { s, t, at: at * 1000 }])), o: Object.fromEntries(c.o.map(([to, id, m, at]) => [`${to}~${id}`, { to, id, m, at: at * 1000 }])) };
      localStorage.setItem(FRIENDS, JSON.stringify(all));
      return true;
    };
    const receive = async () => {
      const packed = location.hash.match(/^#p=([\w-]+)$/)?.[1];
      if (!packed) return;
      try {
        const c = await unpack(packed), saved = accept(c), name = text(c.n, 12);
        if (c.i === me) notice = '내 목록 링크입니다. 친구에게 보내 주세요.';
        else if (!saved) notice = `${name} 님의 더 최근 목록이 이미 있습니다.`;
        else notice = `${name} 님의 목록을 받았습니다. ${readLocal().n ? '둘 다 사이트를 열어 두면 자동으로 이어집니다.' : '아래에서 별명을 저장하면 내 기록도 전해집니다.'}`;
      } catch { notice = '친구 링크를 읽지 못했습니다. 링크가 잘리지 않았는지 확인하고 다시 받아 주세요.'; }
      try { history.replaceState(null, '', '#friends'); } catch { /* 주소를 못 바꾸는 환경 */ }
      document.getElementById('friends').scrollIntoView();
    };

    // ----- 함께 열어 둔 친구와 자동으로 주고받기 -----
    // 별명을 저장한 뒤에만 연결합니다. 내 연결 주소는 내 id이고, 내 링크를 받은 친구만 압니다.
    const links = new Map();  // 친구 id → { conn, sent: 마지막으로 보낸 내용 }
    function online() { return new Set([...links].filter(([, l]) => l.conn.open).map(([id]) => id)); }
    let peer = null, starting = false;
    const sync = () => {
      if (!card) return;
      for (const [id, l] of links) {
        if (!l.conn.open) continue;
        // 다른 친구에게만 보낸 추천은 빼고 보냅니다.
        const body = { ...card, o: card.o.filter(([to]) => to === 'all' || to === id) }, now = JSON.stringify({ ...body, u: 0 });
        if (now === l.sent) continue;
        l.sent = now; l.conn.send(JSON.stringify(body));
      }
    };
    const adopt = conn => {
      const id = conn.peer;
      if (!isId(id) || id === me || readFriends()[id]?.x) return conn.close();
      const link = { conn, sent: '' }, gone = () => { if (links.get(id) === link) { links.delete(id); push(); } };
      if (!links.get(id)?.conn.open) links.set(id, link);
      conn.on('open', () => { links.set(id, link); push(); });
      conn.on('data', data => {
        try {
          if (typeof data !== 'string' || data.length > 300_000) return;
          const c = JSON.parse(data);
          if (c.i === id && !readFriends()[id]?.x && accept(c)) push();
        } catch { /* 모양이 다른 데이터는 버립니다 */ }
      });
      conn.on('close', gone); conn.on('error', gone);
    };
    const dial = () => {
      if (!peer?.open) return;
      for (const [id, b] of Object.entries(readFriends())) if (isId(id) && id !== me && !b?.x && !links.get(id)?.conn.open) {
        links.get(id)?.conn.close(); links.delete(id);
        const conn = peer.connect(id, { reliable: true, serialization: 'raw' });
        if (conn) adopt(conn);
      }
    };
    const connect = async () => {
      if (starting || !/^https?:$/.test(location.protocol)) return;
      starting = true;
      try {
        await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'peerjs.min.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
      } catch { return; }
      const open = () => {
        peer = new Peer(me, window.PEER_OPTIONS || {});
        peer.on('open', dial);
        peer.on('connection', adopt);
        peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 5000));
        // 탭을 두 개 열었을 때처럼 완전히 끊기면 잠시 뒤 새로 시작합니다.
        peer.on('close', () => setTimeout(open, 15000));
        peer.on('error', e => { if (e.type !== 'peer-unavailable' && !peer.destroyed && !peer.open) peer.destroy(); });
      };
      open();
      setInterval(() => { sync(); }, 5000);
      setInterval(dial, 30000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) { dial(); sync(); } });
    };
    addEventListener('storage', push);
    addEventListener('hashchange', async () => { if (location.hash.startsWith('#p=')) { await receive(); push(); } });
    await receive();
    return push();
  }

  // ----- 모임 서버 -----
  const LAST = 'anime-group';
  const remember = v => { try { v ? localStorage.setItem(LAST, v) : localStorage.removeItem(LAST); } catch { /* 저장이 막힌 브라우저 */ } };
  const recall = () => { try { return localStorage.getItem(LAST); } catch { return null; } };
  async function call(path, body) {
    const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error), { code: data.error || 'server' });
    return data;
  }
  async function startServer(onData, onState) {
    const given = new URLSearchParams(location.search).get('g'), code = [given, recall()].find(c => /^[0-9a-f]{20}$/.test(c || ''));
    const api = `/api/g/${code}/`;
    let version = 0, members = [];
    const gate = (kind, note) => { version = 0; me = null; onData([]); onState({ server: true, shared: false, canWrite: false, gate: kind, note }); };
    const load = async () => {
      try {
        const data = await call(`${api}state?v=${version}`);
        if (!data) return;
        const first = !version;
        ({ version, me } = data); members = data.people;
        remember(code);
        if (first) onState({ server: true, shared: true, canWrite: true, admin: data.admin, link: `${location.origin}/?g=${code}`, note: '여기 남긴 기록과 추천은 이 모임에 참여한 사람 모두가 볼 수 있습니다.' });
        onData(members.map(p => person(p.uid, p.body)));
      } catch (e) {
        if (e.code === 'login') gate('join', '모임에 참여하면 친구들의 기록을 보고 내 기록도 남길 수 있습니다.');
        else if (e.code === 'no_group') { remember(null); gate('create', '없는 모임입니다. 링크를 다시 확인하거나 새 모임을 만드세요.'); }
        else if (!version) onState({ server: true, shared: false, canWrite: false, note: '서버에 연결하지 못했습니다. 잠시 뒤 다시 열어 주세요.' });
      }
    };
    Store.create = async () => { location.href = `/?g=${(await call('/api/groups', {})).code}`; };
    if (!code) return gate('create', '모임을 만들고 링크를 보내면 친구들과 본 애니와 한줄평을 나눌 수 있습니다.');
    Store.join = async (name, password) => { await call(`${api}join`, { name, password }); await load(); };
    Store.leave = async () => { await call(`${api}logout`, {}); remember(null); await load(); };
    Store.manage = (action, uid) => call(api + action, { uid }).then(async d => { await load(); return d; });
    Store.save = patch => { const done = queue.then(() => call(`${api}save`, patch)).then(load); queue = done.catch(() => {}); return done; };
    await load();
    setInterval(() => { if (!document.hidden && me) load(); }, 5000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && me) load(); });
  }

  // onData(사람 목록), onState({ shared, canWrite, note, server, gate, link, admin })
  async function start(onData, onState) {
    if (!window.claude?.use) {
      if (/^https?:$/.test(location.protocol) && await call('/api/ping').then(d => d?.ok, () => false)) return startServer(onData, onState);
      return startLocal(onData, onState);
    }
    onState({ shared: true, canWrite: false, note: '기록을 불러오는 중입니다.' });
    [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    me = (await user?.id()) ?? null;
    if (!db) return onState({ shared: true, canWrite: false, note: '기록을 보거나 남기려면 claude.ai에 로그인해 주세요.' });
    const canWrite = !!me && (await user.can('data.write')) !== false;
    const ready = { shared: true, canWrite, note: canWrite ? '본 애니, 평점, 한줄평, 추천은 이 페이지를 볼 수 있는 모두에게 이름과 함께 공개됩니다.' : '지금은 볼 수만 있습니다. 기록을 남기려면 페이지 주인에게 권한을 요청하세요.' };
    const slow = setTimeout(() => onState({ ...ready, note: '연결이 늦어지고 있습니다. 보이는 기록이 최신이 아닐 수 있습니다.' }), 10000);
    onState(ready);
    db.collection('reviews').onSnapshot(snap => {
      if (!snap.metadata.fromCache) { clearTimeout(slow); onState(ready); }
      onData(snap.docs.map(d => person(d.id, d.data())));
    }, () => { clearTimeout(slow); onState({ shared: true, canWrite: false, note: '기록을 불러오지 못했습니다. 페이지를 새로 열어 주세요.' }); });
  }

  async function write(patch) {
    const ref = db.doc('reviews/' + me), now = await ref.get();
    // update는 바뀐 항목만 합치므로 다른 기기에서 남긴 기록을 덮어쓰지 않습니다.
    if (now.exists) return ref.update(patch);
    if (now.metadata.fromCache) throw new Error('not confirmed');
    return ref.set(patch);
  }
  // 같은 문서에는 한 번에 하나씩만 씁니다. 항목을 지울 때는 값을 null로 보냅니다.
  const save = patch => { const done = queue.then(() => write(patch)); queue = done.catch(() => {}); return done; };

  async function names(people) {
    const found = user ? await user.profiles(people.map(p => p.uid)) : {};
    const nick = Object.fromEntries(people.map(p => [p.uid, p.nick]));
    return {
      name: uid => nick[uid] || found[uid]?.name || (uid === me ? '나' : '이름 없는 친구'),
      face: uid => found[uid]?.avatarUrl || '',
    };
  }
  return { start, save, names };
})();
