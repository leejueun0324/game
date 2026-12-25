{
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const byId = Object.fromEntries(ANIME.map(a => [a.id, a]));
  const STAR = 'M12 2.6l2.9 6 6.5.9-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.1 1.1-6.5L2.6 9.5l6.5-.9z';
  let people = [], reviews = [], state = { shared: false, canWrite: false, note: '' }, skip = 0, open = null, busy = false, mineKey = '';

  // 묶음 이미지(sheets/)에 있는 표지는 해당 칸만 보여 주고, 표지에 제목이 없는 경우가 많아 제목을 얹습니다.
  const poster = a => a.sheet !== undefined
    ? `<span class="poster cut" style="background-image:url(sheets/${a.sheet}.jpg);background-position:${a.cell % 4 * 100 / 3}% ${Math.floor(a.cell / 4) * 100 / 3}%"><i${a.title.length > 16 ? ' class="long"' : ''} aria-hidden="true">${esc(a.title)}</i></span>`
    : `<span class="poster"><svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="g-${a.id}" x2="0" y2="1"><stop stop-color="${a.sky[0]}"/><stop offset="1" stop-color="${a.sky[1]}"/></linearGradient></defs><path d="M0 0H300V400H0z" fill="url(#g-${a.id})"/>${a.art}</svg><img src="covers/${a.id}.jpg" alt="" loading="lazy"></span>`;
  // 표지 파일이 없으면 이미지를 지워 아래의 그림이 보이게 합니다.
  document.addEventListener('error', e => { if (e.target.matches?.('.poster img')) e.target.remove(); }, true);
  const starRow = s => !s ? '<strong>봤어요</strong>' : `<span class="score" role="img" aria-label="5점 만점에 ${s}점">${[1, 2, 3, 4, 5].map(i => `<svg viewBox="0 0 24 24" width="18" aria-hidden="true"><path d="${STAR}" fill="${i <= s ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.5"/></svg>`).join('')}</span>`;
  let stats = {}, seen = {};
  const mine = id => seen[id];
  const myself = () => people.find(p => p.mine);
  // 내용이 그대로면 다시 그리지 않아 초점과 펼친 상태를 지킵니다.
  const drawn = new WeakMap();
  const put = (el, html) => { if (drawn.get(el) !== html) { drawn.set(el, html); el.innerHTML = html; } };
  const tally = () => {
    reviews = people.flatMap(p => p.reviews);
    stats = {}; seen = Object.fromEntries((myself()?.reviews || []).map(r => [r.id, r]));
    for (const r of reviews) if (r.s) { const s = stats[r.id] ||= { n: 0, sum: 0, avg: 0 }; s.n++; s.sum += r.s; s.avg = s.sum / s.n; }
  };
  const stat = id => stats[id] || { n: 0, avg: 0 };
  const avgText = id => { const { n, avg } = stat(id); return n ? `평점 ${avg.toFixed(1)} (${n}명)` : '아직 평점 없음'; };
  const when = at => { const m = Math.floor((Date.now() - at) / 6e4); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : new Date(at).toLocaleDateString('ko-KR'); };

  // ----- 추천 -----
  $('moods').innerHTML = Object.entries(MOODS).map(([k, v]) => `<label><input type="checkbox" name="mood" id="mood-${k}" value="${k}"${k === 'heal' ? ' checked' : ''}>${v}</label>`).join('');
  $('lens').innerHTML = Object.entries(LENS).map(([k, v]) => `<label><input type="radio" name="len" id="len-${k}" value="${k}"${k === 'all' ? ' checked' : ''}>${v}</label>`).join('');

  function ranked() {
    const moods = [...document.querySelectorAll('[name=mood]:checked')].map(e => e.value);
    const len = document.querySelector('[name=len]:checked').value;
    // 내가 준 별점으로 장르 취향을 계산: 4~5점은 더하고 1~2점은 뺍니다.
    const taste = {};
    for (const r of reviews) if (r.mine && r.s) for (const g of byId[r.id].genres) taste[g] = (taste[g] || 0) + r.s - 3;
    const loved = {};
    for (const r of reviews) if (!r.mine && r.s >= 4) loved[r.id] = (loved[r.id] || 0) + 1;
    return ANIME.filter(a => !mine(a.id) && (len === 'all' || a.len === len))
      .map(a => {
        const hit = moods.filter(m => a.moods.includes(m)), { n, avg } = stat(a.id);
        const like = a.genres.filter(g => taste[g] > 0);
        const liking = a.genres.reduce((t, g) => t + Math.max(-2, Math.min(2, taste[g] || 0)), 0);
        const why = [hit.length && `${hit.map(m => MOODS[m]).join(', ')}`, like.length && `높게 평가한 ${like.join(', ')} 장르`, loved[a.id] && `친구 ${loved[a.id]}명이 4점 이상`].filter(Boolean).join(' · ');
        return { a, hit: hit.length, why, score: hit.length * 3 + liking + (n ? avg - 3 : 0) + (loved[a.id] ? 1 : 0) };
      })
      .filter(x => !moods.length || x.hit).sort((x, y) => y.score - x.score);
  }
  function drawPicks() {
    const all = ranked();
    if (skip >= all.length) skip = 0;
    $('more').hidden = all.length <= 3;
    $('pickList').innerHTML = all.slice(skip, skip + 3).map(({ a, why }) => `<article class="pick"><a href="#${a.id}" aria-label="${esc(a.title)} 자세히">${poster(a)}</a><div><h3>${esc(a.title)}</h3>${why ? `<p class="why">${esc(why)}</p>` : ''}<p>${esc(a.text)}</p><button type="button" data-open="${a.id}">평가 보기 · 남기기</button></div></article>`).join('')
      || '<p class="none">조건에 맞는 작품이 없습니다. 기분을 더 고르거나 길이를 바꿔 보세요.</p>';
  }
  $('pick').addEventListener('change', () => { skip = 0; drawPicks(); });
  $('pick').addEventListener('submit', e => e.preventDefault());
  $('more').addEventListener('click', () => { skip += 3; drawPicks(); });

  // ----- 전체 작품 -----
  $('genre').insertAdjacentHTML('beforeend', [...new Set(ANIME.flatMap(a => a.genres))].sort((a, b) => a.localeCompare(b, 'ko')).map(g => `<option>${g}</option>`).join(''));
  const squash = s => s.toLowerCase().replace(/\s/g, '');
  const PAGE = 48;
  let shown = '', limit = PAGE;
  function drawGrid() {
    const q = squash($('q').value), g = $('genre').value;
    const name = (a, b) => a.title.localeCompare(b.title, 'ko');
    const order = { score: (a, b) => stat(b.id).avg - stat(a.id).avg, count: (a, b) => stat(b.id).n - stat(a.id).n, new: (a, b) => b.year - a.year || name(a, b), old: (a, b) => a.year - b.year || name(a, b), name }[$('sort').value];
    const all = ANIME.filter(a => squash(a.title + a.studio + a.genres.join() + (a.alt || '')).includes(q) && (!g || a.genres.includes(g)) && !($('unseen').checked && mine(a.id))).sort(order);
    const list = all.slice(0, limit), key = list.map(a => a.id).join();
    $('next').hidden = all.length <= limit;
    $('count').textContent = all.length ? `${all.length}편` : '찾는 작품이 없습니다. 검색어나 장르를 바꿔 보세요.';
    if (key !== shown) {
      shown = key;
      $('grid').innerHTML = list.map(a => `<a class="card" href="#${a.id}">${poster(a)}<b>${esc(a.title)}</b><small>${a.year} · ${esc(a.genres.join(', '))}</small><span class="avg" data-id="${a.id}"></span></a>`).join('');
    }
    for (const e of $('grid').querySelectorAll('.avg')) { e.textContent = avgText(e.dataset.id); e.classList.toggle('no', !stat(e.dataset.id).n); }
  }
  for (const id of ['q', 'genre', 'sort', 'unseen']) $(id).addEventListener('input', () => { limit = PAGE; drawGrid(); });
  $('next').addEventListener('click', () => {
    const from = limit;
    limit += PAGE; drawGrid();
    $('grid').children[from]?.focus({ preventScroll: true });
  });

  // ----- 친구, 한줄평 -----
  let turn = 0, who = null;
  const rated = p => p.reviews.filter(r => r.s);
  const best = p => [...p.reviews].sort((a, b) => b.s - a.s || b.at - a.at);
  function summary(p) {
    const l = rated(p), out = [...(state.online?.has(p.uid) ? ['접속 중'] : []), `본 애니 ${p.reviews.length}편`];
    if (l.length) out.push(`평균 ${(l.reduce((t, r) => t + r.s, 0) / l.length).toFixed(1)}점`);
    if (!p.mine) {
      // 둘 다 별점을 준 작품이 3편 이상일 때만 취향 일치도를 계산합니다.
      const both = l.filter(r => mine(r.id)?.s);
      if (both.length >= 3) out.push(`취향 ${Math.round(100 - both.reduce((t, r) => t + Math.abs(r.s - mine(r.id).s), 0) / both.length * 25)}% 일치`);
      else out.push(`둘 다 본 작품 ${p.reviews.filter(r => mine(r.id)).length}편`);
    }
    return out.join(' · ');
  }
  async function drawSocial() {
    const now = ++turn, { name, face } = await Store.names(people);
    if (now !== turn) return;
    const nm = uid => esc(name(uid)), me = myself();
    const pic = uid => face(uid) ? `<img class="face" src="${esc(face(uid))}" alt="">` : `<span class="face" aria-hidden="true">${esc([...name(uid)][0])}</span>`;
    const by = r => `${starRow(r.s)} <span class="when">${nm(r.uid)} · ${when(r.at)}</span>`;
    const newest = [...reviews].sort((a, b) => b.at - a.at);

    $('where').textContent = state.note;
    $('social').hidden = !state.shared;
    $('nick').hidden = !!state.server;
    $('leave').hidden = !!state.local; $('linkLabel').textContent = state.local ? '내 목록 링크 (친구에게 보내세요)' : '초대 링크 (친구에게 보내세요)';
    $('room').hidden = !state.link; $('link').value = state.link || '';
    $('gate').hidden = !state.gate; $('gate').textContent = state.gate === 'join' ? '모임 참여하기' : '모임 만들기';
    const inbox = !me && !state.canWrite ? [] : people.filter(p => !p.mine).flatMap(p => p.sent)
      .filter(s => (s.to === 'all' || s.to === me?.uid) && !mine(s.id) && !me?.hidden.has(`${s.from}~${s.id}`)).sort((a, b) => b.at - a.at);
    put($('inbox'), inbox.map(s => `<div class="said"><a href="#${s.id}" aria-label="${esc(byId[s.id].title)} 자세히">${poster(byId[s.id])}</a><div><strong>${esc(byId[s.id].title)}</strong>${s.m ? `<q>${esc(s.m)}</q>` : ''}<span class="when">${nm(s.from)} 님이 ${s.to === 'all' ? '모두에게' : '나에게'} 추천 · ${when(s.at)}</span><br><button type="button" data-hide="${esc(`${s.from}~${s.id}`)}">숨기기</button></div></div>`).join('')
      || '<p>아직 받은 추천이 없습니다. 작품을 눌러 먼저 추천을 보내 보세요.</p>');
    put($('people'), [...people].sort((a, b) => b.mine - a.mine || b.reviews.length - a.reviews.length).map(p => `<button type="button" class="who" data-who="${esc(p.uid)}">${pic(p.uid)}<span><b>${nm(p.uid)}${p.mine && name(p.uid) !== '나' ? ' (나)' : ''}</b><small>${summary(p)}</small></span>${p.reviews.length ? `<span class="tops">${best(p).slice(0, 4).map(r => poster(byId[r.id])).join('')}</span>` : ''}</button>`).join('')
      || '<p>아직 참여한 사람이 없습니다. 본 작품을 남기거나 별명을 저장하면 목록에 나타납니다.</p>');
    const sent = [...(me?.sent || [])].sort((a, b) => b.at - a.at);
    $('sentBox').hidden = !sent.length;
    put($('sent'), sent.map(s => {
      const to = people.find(p => p.uid === s.to), saw = to?.reviews.find(r => r.id === s.id);
      return `<div class="said"><a href="#${s.id}" aria-label="${esc(byId[s.id].title)} 자세히">${poster(byId[s.id])}</a><div><strong>${esc(byId[s.id].title)}</strong>${s.m ? `<q>${esc(s.m)}</q>` : ''}<span class="when">${s.to === 'all' ? '모두에게' : `${nm(s.to)} 님에게`} · ${when(s.at)}</span>${s.to === 'all' ? '' : `<br>${saw ? `친구 기록: ${starRow(saw.s)}` : '친구가 아직 안 봤어요'}`}<br><button type="button" data-unsend="${esc(s.key)}">추천 취소</button></div></div>`;
    }).join(''));
    if (document.activeElement !== $('nickName') && !nickTouched) $('nickName').value = me?.nick || '';
    $('nickSave').disabled = !state.canWrite;

    put($('feedList'), newest.filter(r => r.t).slice(0, 8).map(r => `<a class="said" href="#${r.id}">${poster(byId[r.id])}<span><q>${esc(r.t)}</q><strong>${esc(byId[r.id].title)}</strong><br>${by(r)}</span></a>`).join('')
      || '<p>아직 한줄평이 없습니다. 재미있게 본 작품을 눌러 첫 한줄평을 남겨 보세요.</p>');
    put($('dList'), newest.filter(r => r.id === open).map(r => `<div class="said">${by(r)}${r.t ? `<q>${esc(r.t)}</q>` : ''}</div>`).join('') || '<p>아직 본 사람이 없습니다. 첫 기록을 남겨 보세요.</p>');

    // 추천 보내기
    const friends = people.filter(p => !p.mine), keep = $('to').value;
    $('rec').hidden = !state.shared || !state.canWrite;
    put($('to'), `<option value="all">모두에게</option>${friends.map(p => `<option value="${esc(p.uid)}">${nm(p.uid)}${p.reviews.some(r => r.id === open) ? ' (이미 봄)' : ''}</option>`).join('')}`);
    if ([...$('to').options].some(o => o.value === keep)) $('to').value = keep;

    // 한 사람의 목록
    const p = who && people.find(x => x.uid === who);
    if (p) {
      const show = p.mine ? 'all' : $('pShow').value;
      $('pShow').closest('label').hidden = p.mine;
      $('pName').textContent = p.mine ? '내가 본 애니' : `${name(p.uid)} 님이 본 애니`;
      $('pInfo').textContent = summary(p);
      $('pAdmin').hidden = !state.admin || p.mine;
      $('pReset').hidden = !!state.local;
      const list = ($('pSort').value === 'at' ? [...p.reviews].sort((a, b) => b.at - a.at) : best(p)).filter(r => show === 'all' || (show === 'both') === !!mine(r.id));
      put($('pList'), list.map(r => `<a class="said" href="#${r.id}">${poster(byId[r.id])}<span><strong>${esc(byId[r.id].title)}</strong><br>${starRow(r.s)} <span class="when">${when(r.at)}</span>${r.t ? `<q>${esc(r.t)}</q>` : ''}${!p.mine && mine(r.id) ? `<br><span class="when">나: </span>${starRow(mine(r.id).s)}` : ''}</span></a>`).join('') || '<p>여기에 보여 줄 작품이 없습니다.</p>');
    }
  }
  let nickTouched = false;
  const FAIL = '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
  $('nickName').addEventListener('input', () => { nickTouched = true; });
  $('nick').addEventListener('submit', async e => {
    e.preventDefault();
    if (!state.canWrite) return;
    try { await Store.save({ n: $('nickName').value.trim() }); nickTouched = false; $('nickMsg').textContent = '저장했습니다. 이제 친구 목록에 보입니다.'; } catch { $('nickMsg').textContent = FAIL; }
  });
  $('friends').addEventListener('click', async e => {
    const b = e.target.closest('button'), { who: uid, hide, unsend } = b?.dataset || {};
    if (uid) { who = uid; $('pMsg').textContent = ''; resetAdmin(); drawSocial(); $('person').showModal(); $('person').scrollTop = 0; }
    if (!hide && !unsend) return;
    b.disabled = true;
    try { await Store.save(hide ? { d: { [hide]: Date.now() } } : { o: { [unsend]: null } }); } catch { b.disabled = false; b.textContent = '실패, 다시 시도'; }
  });
  for (const id of ['pShow', 'pSort']) $(id).addEventListener('change', drawSocial);
  $('pClose').addEventListener('click', () => $('person').close());
  $('person').addEventListener('close', () => { who = null; });
  // ----- 모임 참여 -----
  const WHY = { name: '별명은 1~12자로 정해 주세요.', password: '비밀번호는 6자 이상이어야 합니다.', wrong: '비밀번호가 다릅니다. 처음 참여한다면 이미 쓰는 별명이니 다른 별명을 골라 주세요.', wait: '여러 번 틀렸습니다. 15분 뒤에 다시 시도해 주세요.', full: '모임이 가득 찼습니다.' };
  $('gate').addEventListener('click', async () => {
    if (state.gate === 'join') return $('join').showModal();
    $('gate').disabled = true;
    try { await Store.create(); } catch { $('gate').disabled = false; $('where').textContent = '모임을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.'; }
  });
  $('jClose').addEventListener('click', () => $('join').close());
  $('joinForm').addEventListener('submit', async e => {
    e.preventDefault();
    $('jGo').disabled = true; $('jMsg').textContent = '';
    try { await Store.join($('jName').value, $('jPass').value); $('jPass').value = ''; $('join').close(); }
    catch (err) { $('jMsg').textContent = WHY[err.code] || '참여하지 못했습니다. 잠시 뒤 다시 시도해 주세요.'; }
    $('jGo').disabled = false;
  });
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('link').value); $('copy').textContent = '복사했어요'; setTimeout(() => { $('copy').textContent = '링크 복사'; }, 2000); }
    catch { $('link').focus(); $('link').select(); }
  });
  // 휴대폰 등 공유 창이 있는 곳에서만 보입니다.
  $('send').hidden = !navigator.share;
  $('send').addEventListener('click', () => navigator.share({ title: '오늘의 애니', text: '나랑 같이 본 애니랑 한줄평 나누자!', url: $('link').value }).catch(() => {}));
  $('leave').addEventListener('click', () => Store.leave().catch(() => { $('where').textContent = '로그아웃하지 못했습니다. 다시 시도해 주세요.'; }));
  // 되돌릴 수 없는 일이라 두 번 눌러야 실행합니다.
  const ADMIN = { pReset: ['reset', '임시 비밀번호 만들기'], pRemove: ['remove', '모임에서 내보내기'] };
  const resetAdmin = () => { for (const [id, [, label]] of Object.entries(ADMIN)) { $(id).textContent = state.local ? '친구 목록에서 지우기' : label; delete $(id).dataset.sure; } };
  for (const [id, [action]] of Object.entries(ADMIN)) $(id).addEventListener('click', async () => {
    if (!$(id).dataset.sure) { resetAdmin(); $(id).dataset.sure = 1; $(id).textContent = state.local ? '내 화면에서 지울까요?' : action === 'remove' ? '기록도 모두 지워집니다. 내보낼까요?' : '지금 비밀번호는 못 쓰게 됩니다. 만들까요?'; return; }
    resetAdmin();
    try {
      const d = await Store.manage(action, who);
      if (action === 'remove') $('person').close(); else $('pMsg').textContent = `임시 비밀번호: ${d.password} (이 창을 닫으면 다시 볼 수 없습니다. 친구에게 직접 알려 주세요.)`;
    } catch { $('pMsg').textContent = FAIL; }
  });
  $('rec').addEventListener('submit', async e => {
    e.preventDefault();
    const to = $('to').value, id = open;
    $('recSend').disabled = true;
    let ok = true;
    try { await Store.save({ o: { [`${to}~${id}`]: { to, id, m: $('recMsg').value.trim(), at: Date.now() } } }); } catch { ok = false; }
    $('recSend').disabled = false;
    if (open !== id) return;
    if (ok) $('recMsg').value = '';
    $('recInfo').textContent = ok ? (state.local ? '추천을 내 목록에 담았습니다. 친구가 사이트를 열어 두면 자동으로 전해지고, 아니면 내 목록 링크를 보내 주세요.' : '추천을 보냈습니다. 받은 친구의 추천함에 나타납니다.') : FAIL;
  });

  // ----- 상세 창 -----
  $('stars').insertAdjacentHTML('beforeend', [1, 2, 3, 4, 5].map(i => `<label><input type="radio" name="star" id="star-${i}" value="${i}" aria-label="${i}점"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"/></svg></label>`).join(''));
  const picked = () => Number(document.querySelector('[name=star]:checked')?.value || 0);
  const count = () => { $('left').textContent = `${$('line').value.length}/60`; };
  let touched = false;
  function fill(s, t) { for (const e of document.getElementsByName('star')) e.checked = Number(e.value) === s; $('line').value = t; count(); }
  function drawDetail() {
    if (!open) return;
    const my = mine(open);
    $('dAvg').textContent = avgText(open);
    if (!touched && !busy) fill(my?.s || 0, my?.t || '');
    $('save').textContent = my ? '수정하기' : '봤어요';
    $('del').hidden = !my;
    $('save').disabled = $('del').disabled = busy || !state.canWrite;
    if (!state.canWrite) $('msg').textContent = state.note;
    else if ($('msg').textContent && $('msg').dataset.k !== 'result') $('msg').textContent = '';
  }
  function say(text) { $('msg').dataset.k = 'result'; $('msg').textContent = text; }
  function show(id) {
    if (open === id && $('detail').open) return;
    const a = byId[id];
    open = id; touched = false; $('msg').textContent = ''; $('msg').dataset.k = '';
    $('recMsg').value = $('recInfo').textContent = '';
    $('dPoster').innerHTML = poster(a).replaceAll(`g-${id}`, `d-${id}`);
    $('dTitle').textContent = a.title;
    $('dMeta').textContent = `${a.year} · ${a.studio} · ${a.run} · ${a.genres.join(', ')}`;
    $('dText').textContent = a.text;
    drawDetail(); drawSocial();
    if (!$('detail').open) $('detail').showModal();
    $('detail').scrollTop = 0;
  }
  const route = () => { const id = location.hash.slice(1); if (Object.hasOwn(byId, id)) show(id); else if ($('detail').open) $('detail').close(); };
  addEventListener('hashchange', route);
  document.addEventListener('click', e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    const button = e.target.closest('[data-open]'), id = button?.dataset.open || e.target.closest('a[href^="#"]')?.hash.slice(1);
    if (!id || !Object.hasOwn(byId, id)) return;
    show(id);
    if (button) location.hash = id;
  });
  $('close').addEventListener('click', () => $('detail').close());
  $('detail').addEventListener('click', e => { if (e.target === $('detail')) { const b = $('detail').getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) $('detail').close(); } });
  $('detail').addEventListener('close', () => {
    if (location.hash.slice(1) === open) try { history.replaceState(null, '', '#works'); } catch { /* 주소를 못 바꾸는 환경 */ }
    open = null; touched = false;
  });
  $('review').addEventListener('input', () => { touched = true; count(); });

  async function send(value, done) {
    const id = open;
    busy = true; drawDetail();
    let ok = true;
    try { await Store.save({ r: { [id]: value } }); } catch { ok = false; }
    busy = false;
    if (open !== id) return drawDetail();
    if (ok) touched = false;
    say(ok ? done : FAIL);
    drawDetail();
    if (ok && !value) fill(0, '');
  }
  $('review').addEventListener('submit', e => {
    e.preventDefault();
    if (busy || !state.canWrite) return;
    send({ s: picked(), t: $('line').value.trim(), at: Date.now() }, '본 애니에 저장했습니다.');
  });
  $('del').addEventListener('click', () => send(null, '기록을 삭제했습니다.'));

  // ----- 시작 -----
  drawPicks(); drawGrid(); drawSocial();
  Store.start(list => {
    people = list; tally();
    const key = JSON.stringify(reviews.map(r => [r.mine, r.id, r.s]));
    if (key !== mineKey) { mineKey = key; drawPicks(); }
    drawGrid(); drawSocial(); drawDetail();
  }, s => { const before = state.gate; state = s; drawDetail(); drawSocial();
    if (s.gate === 'join' && before !== 'join' && !document.querySelector('dialog[open]')) $('join').showModal(); });

  // 새 버전이 게시되어 페이지가 다시 열려도 쓰던 내용을 되살립니다.
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ open, touched, rec: $('recMsg').value, nick: nickTouched ? $('nickName').value : null, s: picked(), t: $('line').value, on: [...document.querySelectorAll('#pick :checked')].map(e => e.id), q: $('q').value, genre: $('genre').value, sort: $('sort').value, limit, unseen: $('unseen').checked }));
  const boot = d => {
    if (d?.on) {
      for (const e of document.querySelectorAll('#pick input')) e.checked = d.on.includes(e.id);
      limit = d.limit || PAGE; $('q').value = d.q; $('genre').value = d.genre; $('sort').value = d.sort; $('unseen').checked = d.unseen;
      drawPicks(); drawGrid();
    }
    route();
    if (d?.open && byId[d.open]) { if (open !== d.open) show(d.open); if (d.touched) { touched = true; fill(d.s, d.t); } $('recMsg').value = d.rec || ''; }
    if (d?.nick != null) { nickTouched = true; $('nickName').value = d.nick; }
  };
  if (hot?.ready) hot.ready(boot); else boot(hot?.data);
}
