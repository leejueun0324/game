// 평점과 한줄평 저장소.
// claude.ai에 게시된 페이지에서는 공유 DB를, 그 밖에서는 이 브라우저의 localStorage를 씁니다.
// 한 사람의 평가는 문서 하나에 모읍니다: reviews/<사용자 id> = { r: { 작품id: { s: 별점, t: 한줄평, at: 시각 } } }
const Store = (() => {
  const KEY = 'anime-reviews', known = new Set(ANIME.map(a => a.id));
  let db, user, me = null;

  // 다른 사람이 쓴 데이터는 믿지 않고 형식을 확인합니다.
  const clean = (uid, body) => Object.entries(body?.r && typeof body.r === 'object' ? body.r : {})
    .filter(([id, v]) => known.has(id) && v && Number.isInteger(v.s) && v.s >= 1 && v.s <= 5)
    .map(([id, v]) => ({ uid, id, s: v.s, t: typeof v.t === 'string' ? v.t.slice(0, 60) : '', at: Number(v.at) || 0, mine: uid === me }));
  const readLocal = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { r: {} }; } catch { return { r: {} }; } };

  // onData(평가 목록), onState({ mode, canWrite, note })
  async function start(onData, onState) {
    if (!window.claude?.use) {
      me = 'me';
      const push = () => onData(clean('me', readLocal()));
      addEventListener('storage', push);
      Store.save = async (id, value) => {
        const body = readLocal();
        if (value) body.r[id] = value; else delete body.r[id];
        localStorage.setItem(KEY, JSON.stringify(body));
        push();
      };
      onState({ canWrite: true, note: '평가는 지금 쓰는 브라우저에만 저장됩니다.' });
      return push();
    }
    onState({ canWrite: false, note: '한줄평을 불러오는 중입니다.' });
    [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    me = (await user?.id()) ?? null;
    if (!db) return onState({ canWrite: false, note: '평가를 보거나 남기려면 claude.ai에 로그인해 주세요.' });
    const canWrite = !!me && (await user.can('data.write')) !== false;
    const ready = { canWrite, note: canWrite ? '평가는 이 페이지를 보는 사람들에게 이름과 함께 공개됩니다.' : '이 페이지에서는 평가를 볼 수만 있습니다. 남기려면 페이지 주인에게 권한을 요청하세요.' };
    const slow = setTimeout(() => onState({ canWrite, note: '연결이 늦어지고 있습니다. 보이는 평가가 최신이 아닐 수 있습니다.' }), 10000);
    onState(ready);
    db.collection('reviews').onSnapshot(snap => {
      if (!snap.metadata.fromCache) { clearTimeout(slow); onState(ready); }
      onData(snap.docs.flatMap(d => clean(d.id, d.data())));
    }, () => { clearTimeout(slow); onState({ canWrite: false, note: '평가를 불러오지 못했습니다. 페이지를 새로 열어 주세요.' }); });
  }

  async function save(id, value) {
    const ref = db.doc('reviews/' + me), now = await ref.get();
    // update는 해당 작품만 바꾸므로 다른 기기에서 남긴 평가를 덮어쓰지 않습니다.
    if (now.exists) return ref.update({ r: { [id]: value } });
    if (now.metadata.fromCache) throw new Error('not confirmed');
    if (value) return ref.set({ r: { [id]: value } });
  }
  async function names(ids) {
    const found = user ? await user.profiles([...new Set(ids)]) : {};
    return uid => uid === me ? '나' : found[uid]?.name || '이름 없는 시청자';
  }
  return { start, save, names };
})();
