// 친구 모임 서버 (Cloudflare Workers + Durable Objects)
// 모임마다 추측하기 어려운 코드가 있고, 그 코드가 든 링크를 받은 사람이 별명과 비밀번호로 참여합니다.
import { DurableObject } from 'cloudflare:workers';

const MAX_MEMBERS = 50, MAX_BODY = 200_000, SESSION_DAYS = 180;
const json = (data, status = 200, headers = {}) => new Response(data === null ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
const fail = (status, error) => json({ error }, status);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function stretch(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100_000 }, key, 256));
}
function same(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (url.pathname === '/api/ping') return json({ ok: true });
    if (request.method === 'POST') {
      // 다른 사이트가 사용자의 쿠키로 요청을 보내지 못하게 막습니다.
      if (request.headers.get('Origin') !== url.origin) return fail(403, 'origin');
      if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return fail(415, 'type');
    }
    if (url.pathname === '/api/groups' && request.method === 'POST') {
      const code = random(10);
      await env.GROUP.get(env.GROUP.idFromName(code)).create();
      return json({ code });
    }
    const m = url.pathname.match(/^\/api\/g\/([0-9a-f]{20})\/([a-z]+)$/);
    if (!m) return fail(404, 'not_found');
    return env.GROUP.get(env.GROUP.idFromName(m[1])).fetch(request);
  },
};

export class Group extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ready = this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'members'").toArray().length > 0;
  }
  one(q, ...args) { return this.sql.exec(q, ...args).toArray()[0]; }

  create() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS members (uid TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, salt TEXT, hash TEXT, body TEXT NOT NULL DEFAULT '{}', admin INTEGER DEFAULT 0, fails INTEGER DEFAULT 0, until INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, uid TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (version INTEGER NOT NULL);
      INSERT INTO meta (version) VALUES (1);`);
    this.ready = true;
  }
  bump() { this.sql.exec('UPDATE meta SET version = version + 1'); }

  async fetch(request) {
    if (!this.ready) return fail(404, 'no_group');
    const url = new URL(request.url), [, , , code, action] = url.pathname.split('/');
    const route = `${request.method} ${action}`;
    const cookie = (value, age) => ({ 'Set-Cookie': `s=${value}; Path=/api/g/${code}; Max-Age=${age}; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}` });

    let input = {};
    if (request.method === 'POST') {
      const raw = await request.text();
      if (raw.length > 20_000) return fail(413, 'too_big');
      try { input = JSON.parse(raw); } catch { return fail(400, 'json'); }
      if (!input || typeof input !== 'object') return fail(400, 'json');
    }
    if (route === 'POST join') return this.join(input, cookie);

    const raw = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)s=([0-9a-f]{64})/)?.[1];
    const token = raw && await sha(raw);
    const me = token && this.one('SELECT m.* FROM sessions s JOIN members m ON m.uid = s.uid WHERE s.token = ? AND s.expires > ?', token, Date.now());
    if (!me) return fail(401, 'login');

    if (route === 'GET state') {
      const { version } = this.one('SELECT version FROM meta');
      if (url.searchParams.get('v') === String(version)) return new Response(null, { status: 204 });
      const people = this.sql.exec('SELECT uid, name, body, admin FROM members').toArray().map(p => ({ uid: p.uid, admin: !!p.admin, body: { ...JSON.parse(p.body), n: p.name } }));
      return json({ version, me: me.uid, admin: !!me.admin, people });
    }
    if (route === 'POST save') {
      const body = merge(JSON.parse(me.body), input);
      if (!body) return fail(400, 'invalid');
      const text = JSON.stringify(body);
      if (text.length > MAX_BODY) return fail(413, 'too_big');
      this.sql.exec('UPDATE members SET body = ? WHERE uid = ?', text, me.uid);
      this.bump();
      return json({ ok: true });
    }
    if (route === 'POST logout') {
      this.sql.exec('DELETE FROM sessions WHERE token = ?', token);
      return json({ ok: true }, 200, cookie('', 0));
    }
    // 모임을 만든 사람만: 비밀번호를 잊은 친구에게 임시 비밀번호를 만들어 주거나 내보냅니다.
    if (route === 'POST reset' || route === 'POST remove') {
      const target = this.one('SELECT uid FROM members WHERE uid = ?', String(input.uid));
      if (!me.admin || !target || target.uid === me.uid) return fail(403, 'admin');
      if (action === 'remove') {
        this.sql.exec('DELETE FROM sessions WHERE uid = ?', target.uid);
        this.sql.exec('DELETE FROM members WHERE uid = ?', target.uid);
        this.bump();
        return json({ ok: true });
      }
      const password = random(4), salt = random(16), hash = await stretch(password, salt);
      this.sql.exec('UPDATE members SET salt = ?, hash = ?, fails = 0, until = 0 WHERE uid = ?', salt, hash, target.uid);
      this.sql.exec('DELETE FROM sessions WHERE uid = ?', target.uid);
      return json({ password });
    }
    return fail(404, 'not_found');
  }

  async join(input, cookie) {
    const name = typeof input.name === 'string' ? input.name.normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim() : '';
    const password = typeof input.password === 'string' ? input.password : '';
    if (!name || [...name].length > 12) return fail(400, 'name');
    if (password.length < 6 || password.length > 100) return fail(400, 'password');
    let member = this.one('SELECT * FROM members WHERE name = ?', name);
    if (member) {
      if (member.until > Date.now()) return fail(429, 'wait');
      // 확인하는 동안 동시에 들어온 시도도 세도록, 먼저 실패로 적고 맞으면 되돌립니다.
      const fails = member.fails + 1;
      this.sql.exec('UPDATE members SET fails = ?, until = ? WHERE uid = ?', fails % 10, fails >= 10 ? Date.now() + 15 * 60_000 : 0, member.uid);
      if (!same(await stretch(password, member.salt), member.hash)) return fail(403, 'wrong');
      this.sql.exec('UPDATE members SET fails = 0, until = 0 WHERE uid = ?', member.uid);
    } else {
      const salt = random(16), hash = await stretch(password, salt);
      // 비밀번호를 계산하는 사이에 같은 별명이 생겼을 수 있어 다시 확인합니다.
      if (this.one('SELECT 1 FROM members WHERE name = ?', name)) return fail(403, 'wrong');
      const { n } = this.one('SELECT COUNT(*) AS n FROM members');
      if (n >= MAX_MEMBERS) return fail(403, 'full');
      member = { uid: `m${random(8)}` };
      this.sql.exec('INSERT INTO members (uid, name, salt, hash, admin) VALUES (?, ?, ?, ?, ?)', member.uid, name, salt, hash, n === 0 ? 1 : 0);
      this.bump();
    }
    const token = random(32), age = SESSION_DAYS * 86400;
    this.sql.exec('DELETE FROM sessions WHERE expires < ?', Date.now());
    this.sql.exec('INSERT INTO sessions (token, uid, expires) VALUES (?, ?, ?)', await sha(token), member.uid, Date.now() + age * 1000);
    return json({ ok: true }, 200, cookie(token, age));
  }
}

// 받은 변경을 확인해 합칩니다. 정해진 모양이 아니면 null을 돌려줍니다. 값이 null이면 그 항목을 지웁니다.
function merge(body, patch) {
  const id = v => typeof v === 'string' && /^[a-z0-9]{1,20}$/.test(v);
  const text = v => typeof v === 'string' && v.length <= 60;
  const check = {
    r: (k, v) => id(k) && Number.isInteger(v.s) && v.s >= 0 && v.s <= 5 && text(v.t) && { s: v.s, t: v.t, at: Date.now() },
    o: (k, v) => id(v.to) && id(v.id) && k === `${v.to}~${v.id}` && text(v.m) && { to: v.to, id: v.id, m: v.m, at: Date.now() },
    d: k => /^[a-z0-9]{1,20}~[a-z0-9]{1,20}$/.test(k) && Date.now(),
  };
  for (const [part, items] of Object.entries(patch)) {
    if (!Object.hasOwn(check, part) || !items || typeof items !== 'object') return null;
    const target = body[part] = { ...body[part] };
    for (const [k, v] of Object.entries(items)) {
      if (v === null) { delete target[k]; continue; }
      const ok = check[part](k, Object(v));
      if (!ok) return null;
      target[k] = ok;
    }
  }
  return body;
}
