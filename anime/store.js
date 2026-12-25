// 본 애니, 평점, 한줄평, 친구 추천 저장소.
// claude.ai에 게시된 페이지에서는 공유 DB를, 그 밖에서는 이 브라우저의 localStorage를 씁니다.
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

  // onData(사람 목록), onState({ shared, canWrite, note })
  async function start(onData, onState) {
    if (!window.claude?.use) {
      me = 'me';
      const push = () => onData([person('me', readLocal())]);
      addEventListener('storage', push);
      Store.save = async patch => {
        const body = readLocal();
        for (const [k, v] of Object.entries(patch)) body[k] = v && typeof v === 'object' ? { ...obj(body[k]), ...v } : v;
        localStorage.setItem(KEY, JSON.stringify(body));
        push();
      };
      onState({ shared: false, canWrite: true, note: '기록은 지금 쓰는 브라우저에만 저장됩니다. 친구 기능은 claude.ai 링크로 열었을 때 쓸 수 있습니다.' });
      return push();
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
