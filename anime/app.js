{
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const byId = Object.fromEntries(ANIME.map(a => [a.id, a]));
  const STAR = 'M12 2.6l2.9 6 6.5.9-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.1 1.1-6.5L2.6 9.5l6.5-.9z';
  let reviews = [], state = { canWrite: false, note: '' }, skip = 0, open = null, busy = false, mineKey = '';

  // 묶음 이미지(sheets/)에 있는 표지는 해당 칸만 보여 주고, 표지에 제목이 없는 경우가 많아 제목을 얹습니다.
  const poster = a => a.sheet !== undefined
    ? `<span class="poster cut" style="background-image:url(sheets/${a.sheet}.jpg);background-position:${a.cell % 4 * 100 / 3}% ${Math.floor(a.cell / 4) * 100 / 3}%"><i${a.title.length > 16 ? ' class="long"' : ''} aria-hidden="true">${esc(a.title)}</i></span>`
    : `<span class="poster"><svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="g-${a.id}" x2="0" y2="1"><stop stop-color="${a.sky[0]}"/><stop offset="1" stop-color="${a.sky[1]}"/></linearGradient></defs><path d="M0 0H300V400H0z" fill="url(#g-${a.id})"/>${a.art}</svg><img src="covers/${a.id}.jpg" alt="" loading="lazy"></span>`;
  // 표지 파일이 없으면 이미지를 지워 아래의 그림이 보이게 합니다.
  document.addEventListener('error', e => { if (e.target.matches?.('.poster img')) e.target.remove(); }, true);
  const starRow = s => `<span class="score" role="img" aria-label="5점 만점에 ${s}점">${[1, 2, 3, 4, 5].map(i => `<svg viewBox="0 0 24 24" width="18" aria-hidden="true"><path d="${STAR}" fill="${i <= s ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.5"/></svg>`).join('')}</span>`;
  const mine = id => reviews.find(r => r.mine && r.id === id);
  let stats = {};
  const tally = () => {
    stats = {};
    for (const r of reviews) { const s = stats[r.id] ||= { n: 0, sum: 0, avg: 0 }; s.n++; s.sum += r.s; s.avg = s.sum / s.n; }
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
    for (const r of reviews) if (r.mine) for (const g of byId[r.id].genres) taste[g] = (taste[g] || 0) + r.s - 3;
    return ANIME.filter(a => !mine(a.id) && (len === 'all' || a.len === len))
      .map(a => {
        const hit = moods.filter(m => a.moods.includes(m)), { n, avg } = stat(a.id);
        const like = a.genres.filter(g => taste[g] > 0);
        const liking = a.genres.reduce((t, g) => t + Math.max(-2, Math.min(2, taste[g] || 0)), 0);
        const why = [hit.length && `${hit.map(m => MOODS[m]).join(', ')}`, like.length && `높게 평가한 ${like.join(', ')} 장르`].filter(Boolean).join(' · ');
        return { a, hit: hit.length, why, score: hit.length * 3 + liking + (n ? avg - 3 : 0) };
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

  // ----- 한줄평 목록 -----
  let turn = 0;
  async function drawFeed() {
    const now = ++turn, newest = [...reviews].sort((a, b) => b.at - a.at);
    const feed = newest.filter(r => r.t).slice(0, 8), here = newest.filter(r => r.id === open);
    const name = await Store.names([...feed, ...here].map(r => r.uid));
    if (now !== turn) return;
    const by = r => `${starRow(r.s)} <span class="when">${esc(name(r.uid))} · ${when(r.at)}</span>`;
    $('feedList').innerHTML = feed.map(r => `<a class="said" href="#${r.id}">${poster(byId[r.id])}<span><q>${esc(r.t)}</q><strong>${esc(byId[r.id].title)}</strong><br>${by(r)}</span></a>`).join('')
      || '<p>아직 한줄평이 없습니다. 재미있게 본 작품을 눌러 첫 한줄평을 남겨 보세요.</p>';
    $('dList').innerHTML = here.map(r => `<div class="said">${by(r)}${r.t ? `<q>${esc(r.t)}</q>` : ''}</div>`).join('') || '<p>아직 평가가 없습니다. 첫 평가를 남겨 보세요.</p>';
  }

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
    $('save').textContent = my ? '수정하기' : '남기기';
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
    $('dPoster').innerHTML = poster(a).replaceAll(`g-${id}`, `d-${id}`);
    $('dTitle').textContent = a.title;
    $('dMeta').textContent = `${a.year} · ${a.studio} · ${a.run} · ${a.genres.join(', ')}`;
    $('dText').textContent = a.text;
    drawDetail(); drawFeed();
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
    try { await Store.save(id, value); } catch { ok = false; }
    busy = false;
    if (open !== id) return drawDetail();
    if (ok) touched = false;
    say(ok ? done : '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    drawDetail();
    if (ok && !value) fill(0, '');
  }
  $('review').addEventListener('submit', e => {
    e.preventDefault();
    if (busy || !state.canWrite) return;
    if (!picked()) return say('별점을 먼저 골라 주세요.');
    send({ s: picked(), t: $('line').value.trim(), at: Date.now() }, '평가를 저장했습니다.');
  });
  $('del').addEventListener('click', () => send(null, '평가를 삭제했습니다.'));

  // ----- 시작 -----
  drawPicks(); drawGrid(); drawFeed();
  Store.start(list => {
    reviews = list; tally();
    const key = JSON.stringify(list.filter(r => r.mine).map(r => [r.id, r.s]));
    if (key !== mineKey) { mineKey = key; drawPicks(); }
    drawGrid(); drawFeed(); drawDetail();
  }, s => { state = s; $('where').textContent = s.note; drawDetail(); });

  // 새 버전이 게시되어 페이지가 다시 열려도 쓰던 내용을 되살립니다.
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ open, touched, s: picked(), t: $('line').value, on: [...document.querySelectorAll('#pick :checked')].map(e => e.id), q: $('q').value, genre: $('genre').value, sort: $('sort').value, limit, unseen: $('unseen').checked }));
  const boot = d => {
    if (d?.on) {
      for (const e of document.querySelectorAll('#pick input')) e.checked = d.on.includes(e.id);
      limit = d.limit || PAGE; $('q').value = d.q; $('genre').value = d.genre; $('sort').value = d.sort; $('unseen').checked = d.unseen;
      drawPicks(); drawGrid();
    }
    route();
    if (d?.open && byId[d.open]) { if (open !== d.open) show(d.open); if (d.touched) { touched = true; fill(d.s, d.t); } }
  };
  if (hot?.ready) hot.ready(boot); else boot(hot?.data);
}
