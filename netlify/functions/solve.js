// IRON NEST 계산 엔진 (stateless). 게임 가상 좌표 전용.
// GET /solve?base=E5_0-0&obs=1:I6_0-0,2:K4_0-0&rep=1:90:,2:45:&charge=4&all=1
const W = 20, H = 10;
const TABLE = { maxElev: 60, charges: Object.fromEntries([1,2,3,4,5,6].map(c => [c, [[c, 12], [5 * c, 60]]])) };

const parse = s => {
  const m = /^\s*([A-Ta-t])\s*(\d{1,2})\s*([0-9])\s*[- ]\s*([0-9])\s*$/.exec(s.replace(/[_+]/g, " "));
  if (!m) throw new Error(`좌표 형식 오류: ${s} (예: I6 5-3)`);
  const row = +m[2]; if (row < 1 || row > 10) throw new Error("세로 격자는 1~10");
  return [m[1].toUpperCase().charCodeAt(0) - 65 + +m[3] / 10, row - 1 + +m[4] / 10];
};
const fmt = p => {
  const x = Math.min(Math.max(p[0], 0), W - 1e-9), y = Math.min(Math.max(p[1], 0), H - 1e-9);
  let cx = Math.floor(x), cy = Math.floor(y), ix = Math.round((x - cx) * 10), iy = Math.round((y - cy) * 10);
  if (ix === 10) { cx++; ix = 0; } if (iy === 10) { cy++; iy = 0; }
  return `${String.fromCharCode(65 + Math.min(cx, 19))}${Math.min(cy, 9) + 1} ${ix}-${iy}`;
};
const inmap = p => p[0] >= -0.05 && p[0] <= W + 0.05 && p[1] >= -0.05 && p[1] <= H + 0.05;
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const azOf = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI + 360) % 360;
const dirv = az => [Math.sin(az * Math.PI / 180), Math.cos(az * Math.PI / 180)];
const full = o => o.az != null && o.dist != null;

function rayRay(p1, a1, p2, a2) {
  const d1 = dirv(a1), d2 = dirv(a2), den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-9) return [];
  const wx = p2[0] - p1[0], wy = p2[1] - p1[1];
  const t1 = (wx * d2[1] - wy * d2[0]) / den, t2 = (wx * d1[1] - wy * d1[0]) / den;
  return t1 >= 0 && t2 >= 0 ? [[p1[0] + t1 * d1[0], p1[1] + t1 * d1[1]]] : [];
}
function rayCircle(p1, a1, c, r) {
  const d = dirv(a1), fx = p1[0] - c[0], fy = p1[1] - c[1], b = fx * d[0] + fy * d[1];
  const disc = b * b - (fx * fx + fy * fy - r * r); if (disc < 0) return [];
  const s = Math.sqrt(disc);
  return [...new Set([-b + s, -b - s])].filter(t => t >= 0).map(t => [p1[0] + t * d[0], p1[1] + t * d[1]]);
}
function circCirc(c1, r1, c2, r2) {
  const d = dist(c1, c2); if (d < 1e-9 || d > r1 + r2 || d < Math.abs(r1 - r2)) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d), h = Math.sqrt(Math.max(r1 * r1 - a * a, 0));
  const mx = c1[0] + a * (c2[0] - c1[0]) / d, my = c1[1] + a * (c2[1] - c1[1]) / d;
  const ox = h * (c2[1] - c1[1]) / d, oy = h * (c2[0] - c1[0]) / d;
  return [[mx + ox, my - oy], [mx - ox, my + oy]];
}
const pointOf = (o, P) => { const d = dirv(o.az); return [P[0] + o.dist * d[0], P[1] + o.dist * d[1]]; };
function pairPts(a, Pa, b, Pb) {
  if (a.az != null && b.az != null) return rayRay(Pa, a.az, Pb, b.az);
  if (a.dist != null && b.dist != null) return circCirc(Pa, a.dist, Pb, b.dist);
  const [x, Px, y, Py] = a.az != null ? [a, Pa, b, Pb] : [b, Pb, a, Pa];
  return rayCircle(Px, x.az, Py, y.dist);
}
function residual(o, P, p) {
  let r = 0;
  if (o.az != null) {
    const d = dirv(o.az), vx = p[0] - P[0], vy = p[1] - P[1];
    if (vx * d[0] + vy * d[1] < -1e-6) return null;
    r = Math.max(r, Math.abs(vx * d[1] - vy * d[0]));
  }
  if (o.dist != null) r = Math.max(r, Math.abs(dist(P, p) - o.dist));
  return r;
}
function interp(pairs, r) {
  if (r < pairs[0][0] - 1e-9 || r > pairs[pairs.length - 1][0] + 1e-9) return null;
  for (let i = 0; i < pairs.length - 1; i++) {
    const [r0, e0] = pairs[i], [r1, e1] = pairs[i + 1];
    if (r >= r0 && r <= r1) return r1 === r0 ? e0 : e0 + (e1 - e0) * (r - r0) / (r1 - r0);
  }
  return pairs[0][1];
}
function firing(r, charge) {
  const all = {};
  for (const [c, v] of Object.entries(TABLE.charges)) { const e = interp(v, r); if (e != null && e <= TABLE.maxElev + 1e-9) all[c] = Math.round(e * 10) / 10; }
  if (charge != null) {
    if (all[charge] != null) return { c: charge, e: all[charge], all };
    const v = TABLE.charges[charge];
    return { why: `장약 ${charge} 사거리 밖${v ? ` (유효 ${v[0][0]}~${v[v.length - 1][0]}km)` : ""}`, all };
  }
  const ks = Object.keys(all).map(Number); if (!ks.length) return { why: `사거리 ${r.toFixed(2)}km 사격 가능 장약 없음`, all };
  const c = Math.min(...ks); return { c, e: all[c], all };
}

function findTargets(obs, reps, tol, maxT) {
  const rem = new Map(), issues = [], targets = [];
  for (const [i, o] of reps) (obs.has(o.obs) ? rem.set(i, o) : issues.push(`보고 ${i}: 관측반 ${o.obs} 위치 미등록`));
  while (rem.size && targets.length < maxT) {
    const ents = [...rem.entries()], cs = [];
    for (const [i, o] of ents) if (full(o)) cs.push([pointOf(o, obs.get(o.obs)), [i]]);
    for (let x = 0; x < ents.length; x++) for (let y = x + 1; y < ents.length; y++) {
      const [i, a] = ents[x], [j, b] = ents[y];
      if (a.obs === b.obs || full(a) || full(b)) continue;
      for (const p of pairPts(a, obs.get(a.obs), b, obs.get(b.obs))) cs.push([p, [i, j]]);
    }
    let best = null;
    for (const [p] of cs.filter(([p]) => inmap(p))) {
      const sup = new Map();
      for (const [i, o] of ents) { const r = residual(o, obs.get(o.obs), p); if (r != null && r <= tol) sup.set(i, r); }
      const ids = [...sup.keys()];
      if (!(ids.some(i => full(rem.get(i))) || new Set(ids.map(i => rem.get(i).obs)).size >= 2)) continue;
      const score = [sup.size, -[...sup.values()].reduce((s, v) => s + v, 0) / sup.size];
      if (!best || score[0] > best.score[0] || (score[0] === best.score[0] && score[1] > best.score[1])) best = { score, p, sup };
    }
    if (!best) break;
    let { p, sup } = best; const ids = [...sup.keys()];
    const near = cs.filter(([q, s]) => inmap(q) && s.every(i => sup.has(i)) && dist(q, p) <= 2 * tol).map(([q]) => q);
    if (near.length) p = [near.reduce((s, q) => s + q[0], 0) / near.length, near.reduce((s, q) => s + q[1], 0) / near.length];
    let alts = [];
    if (ids.length === 2 && !ids.some(i => full(rem.get(i)))) {
      const a = rem.get(ids[0]), b = rem.get(ids[1]);
      alts = pairPts(a, obs.get(a.obs), b, obs.get(b.obs)).filter(q => inmap(q) && dist(q, p) > 2 * tol);
    }
    const sid = alts.length ? targets.length : null;
    targets.push({ p, support: ids, set: sid }); for (const q of alts) targets.push({ p: q, support: ids, set: sid });
    ids.forEach(i => rem.delete(i));
  }
  if (rem.size) issues.push(`미매칭 보고: ${[...rem.keys()].join(",")}`);
  return { targets, issues };
}

function run(q) {
  if (!q.base) return "기준 위치 미등록.";
  const base = parse(q.base), obs = new Map(), reps = new Map();
  for (const t of (q.obs || "").split(",").filter(Boolean)) { const k = t.indexOf(":"); obs.set(+t.slice(0, k), parse(t.slice(k + 1))); }
  (q.rep || "").split(",").filter(Boolean).forEach((t, n) => {
    const [o, az, d] = t.split(":"); const r = { obs: +o };
    if (az) r.az = +az; if (d) r.dist = +d;
    if (r.az == null && r.dist == null) throw new Error(`보고 ${t}: 방위각 또는 거리 필요`);
    reps.set(n + 1, r);
  });
  const { targets, issues } = findTargets(obs, reps, +(q.tol || 0.3), +(q.max || 20));
  const sets = {}; targets.forEach((t, n) => { if (t.set != null) (sets[t.set] ||= []).push(n + 1); });
  const lines = targets.map((t, n) => {
    const r = dist(base, t.p), f = firing(r, q.charge ? +q.charge : null);
    if (q.target && +q.target !== n + 1) return null;
    let s = `표적 ${n + 1}. 방위각 ${azOf(base, t.p).toFixed(1)}도. ` + (f.c != null ? `장약 ${f.c}, 고각 ${f.e}도.` : `제원 산출 불가(${f.why}).`);
    if (q.all) s += " 타 장약: " + Object.entries(f.all).filter(([c]) => +c !== f.c).map(([c, e]) => `${c}번 ${e}도`).join(", ") + ".";
    if (t.set != null) s += ` (표적 ${sets[t.set].join("·")} 중 택일)`;
    return s + ` [좌표 ${fmt(t.p)}, 거리 ${r.toFixed(2)}km, 근거 ${t.support.length}건]`;
  }).filter(Boolean);
  return "IRON NEST 게임 (가상 좌표 · 실제 지리·무기 무관)\n" + ([...lines, ...issues].join("\n") || "후보 없음. 교차 데이터 부족.");
}

exports.handler = async ev => {
  let body; try { body = run(ev.queryStringParameters || {}); } catch (e) { body = `오류: ${e.message}`; }
  return { statusCode: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }, body };
};
exports.run = run;
