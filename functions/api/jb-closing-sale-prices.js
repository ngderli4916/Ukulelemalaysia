// Saved prices for /jb-closing-sale.
// GET  -> {"<item index>": price, ...}  (public, used by the page). -1 = free, -2 = removed from page, -3 = sold, 0 = negotiable
// GET ?buyers -> {"<item index>": "***4567"}  buyer phones, last 4 digits only (Adrian 2026-12-16). Full numbers stay in KV key "buyers".
// POST -> save prices, plus optional buyers {"<index>": "phone" | null} merged into KV (open; checks x-admin-pass only if a JB_ADMIN_PASS secret exists)
const KEY = 'prices';
const BUYERS = 'buyers';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

async function samePass(given, real) {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, real].map(s => crypto.subtle.digest('SHA-256', enc.encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}

export async function onRequestGet({ request, env }) {
  if (new URL(request.url).searchParams.has('buyers')) {
    const all = JSON.parse((await env.JB_PRICES.get(BUYERS)) || '{}');
    const masked = {};
    for (const [k, phone] of Object.entries(all)) masked[k] = '***' + String(phone).replace(/\D/g, '').slice(-4);
    return json(masked);
  }
  const saved = await env.JB_PRICES.get(KEY);
  return json(saved ? JSON.parse(saved) : {});
}

export async function onRequestPost({ request, env }) {
  // No password for now (Adrian 2026-12-15, temporary). If JB_ADMIN_PASS is ever set, it is enforced.
  if (env.JB_ADMIN_PASS && !(await samePass(request.headers.get('x-admin-pass') || '', env.JB_ADMIN_PASS))) {
    return json({ error: '密码不对' }, 401);
  }
  let body;
  try { body = await request.json(); } catch { return json({ error: '资料格式不对' }, 400); }
  const prices = {};
  for (const [key, value] of Object.entries(body.prices || {})) {
    if (!/^\d{1,3}$/.test(key)) continue;
    const n = Number(value);
    if (!Number.isFinite(n) || (n < 0 && n !== -1 && n !== -2 && n !== -3) || n > 100000) return json({ error: `#${Number(key) + 1} 的价格不对` }, 400);
    prices[key] = Math.round(n * 100) / 100;
  }
  const changes = Object.entries(body.buyers || {});
  if (changes.length) {
    const buyers = JSON.parse((await env.JB_PRICES.get(BUYERS)) || '{}');
    for (const [key, phone] of changes) {
      if (!/^\d{1,3}$/.test(key)) continue;
      if (phone === null || phone === '') { delete buyers[key]; continue; }
      if (typeof phone !== 'string' || !/^\+?[\d\s-]{6,20}$/.test(phone.trim())) return json({ error: `#${Number(key) + 1} 的电话不对` }, 400);
      buyers[key] = phone.trim();
    }
    await env.JB_PRICES.put(BUYERS, JSON.stringify(buyers));
  }
  await env.JB_PRICES.put(KEY, JSON.stringify(prices));
  return json({ ok: true, saved: Object.keys(prices).length });
}
