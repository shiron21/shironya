// IRON NEST 계산 엔진 (stateless). 게임 가상 좌표 전용.
// GET /solve?base=E5_0-0&obs=1:I6_0-0,2:K4_0-0&rep=1:90:,2:45:&charge=4&all=1
const W = 20, H = 10;
const TABLE = require("./firing_table.json"); // 장약별 사격표 (교체 가능)
const AMMO = require("./ammo.json"); // 탄종 테이블 (값은 사용자 제공 전까지 null)

// 조준점 규칙 (IRFCS snapPoint 와 동일): 좌표 "I6 5-3" 은 그 0.1km(100m) 칸의 **중앙**(+0.05km)을 뜻한다. "I6" 만 쓰면 1km 격자의 중앙.
// 정밀사격 분면: 칸(0.1km 또는 1km 격자)을 4등분한 한 분면의 중심. 수학 사분면 관례.
const QUAD = { 1: [0.75, 0.75], 2: [0.25, 0.75], 3: [0.25, 0.25], 4: [0.75, 0.25] }; // [동쪽 비율, 북쪽 비율]: 1=북동 2=북서 3=남서 4=남동
const QUAD_SUFFIX = /\s*(?:[Qq]\s*[1-4]|[1-4]\s*사분면)\s*$/;
// "I6 5-3" (0.1km 칸 중앙), "I6" (1km 격자 중앙), "I6 Q1"/"I6 1사분면" (1km 격자의 1분면), "I6 5-3 Q2" (0.1km 칸의 2분면)
const parse = s => {
  const m = /^([A-Ta-t])\s*(\d{1,2})(?:\s*([0-9])\s*[- ]\s*([0-9]))?(?:\s*(?:[Qq]\s*([1-4])|([1-4])\s*사분면))?$/.exec(s.replace(/[_+]/g, " ").trim());
  if (!m) throw new Error(`좌표 형식 오류: ${s} (예: I6 5-3, I6, 정밀사격 I6 Q1)`);
  const quad = m[5] || m[6], row = +m[2]; if (row < 1 || row > 10) throw new Error("세로 격자는 1~10");
  const col = m[1].toUpperCase().charCodeAt(0) - 65, L = m[1].toUpperCase();
  const fine = m[3] != null, size = fine ? 0.1 : 1;
  const o = fine ? [col + +m[3] / 10, row - 1 + +m[4] / 10] : [col, row - 1];
  if (!quad) return [o[0] + size / 2, o[1] + size / 2];
  const [fx, fy] = QUAD[quad];
  return Object.assign([o[0] + size * fx, o[1] + size * fy], { quad: +quad, cell: fine ? `${L}${row} ${m[3]}-${m[4]}` : `${L}${row}` });
};
const fmt = p => { // 점이 속한 0.1km 칸 (IRFCS 와 동일하게 내림)
  const x = Math.min(Math.max(p[0], 0), W - 1e-9), y = Math.min(Math.max(p[1], 0), H - 1e-9);
  const cx = Math.floor(x), cy = Math.floor(y), ix = Math.min(9, Math.floor((x - cx) * 10 + 1e-9)), iy = Math.min(9, Math.floor((y - cy) * 10 + 1e-9));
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
function firing(r, charge, ammo) {
  const all = {}, lo = ammo?.chargeMin ?? -Infinity, hi = ammo?.chargeMax ?? Infinity;
  for (const [c, v] of Object.entries(TABLE.charges)) { if (+c < lo || +c > hi) continue; const e = interp(v, r); if (e != null && e <= TABLE.maxElev + 1e-9) all[c] = e; }
  if (charge != null) {
    if (charge < lo || charge > hi) return { why: `장약 ${charge} 는 탄종 ${ammo.id} 허용 범위 밖 (${lo === -Infinity ? "" : lo}~${hi === Infinity ? "" : hi})`, all };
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

// ── 사격 결과 보정 훅 (공식 미정: 기본은 항등). 사용자가 공식을 주면 hooks.applyCorrection 만 교체.
// sol = {az, range, charge, elev}, ctx = {target, base, p, ammo, shots}. 새 sol 을 돌려주거나 falsy 면 원본 사용.
const SHOT_FIELDS = ["target", "az", "charge", "elev", "ammo", "result", "devDir", "devKm"]; // result: 명중/근접/이탈
const normShots = a => Array.isArray(a) ? a.map(s => Object.fromEntries(SHOT_FIELDS.map(k => [k, s?.[k] ?? null]))) : [];
const hooks = { applyCorrection: sol => sol };

const numOrNull = v => v == null || v === "" || !Number.isFinite(+v) ? null : +v;
const cmpNum = (a, b) => (isNaN(+a) || isNaN(+b)) ? String(a).localeCompare(String(b)) : +a - +b;

function run(q) {
  if (!q.base) return "기준 위치 미등록.";
  const base = parse(q.base), obs = new Map(), reps = new Map(), issues = [];
  const dg = numOrNull(q.digits), digits = dg == null ? 1 : Math.min(4, Math.max(0, Math.round(dg)));
  const rd = x => Math.round(x * 10 ** digits) / 10 ** digits;
  const fmtAz = a => { const s = a.toFixed(digits); return +s >= 360 ? (0).toFixed(digits) : s; };

  if (Array.isArray(q.obs)) for (const o of q.obs) obs.set(+o.id, parse(String(o.pos)));
  else for (const t of (q.obs || "").split(",").filter(Boolean)) { const k = t.indexOf(":"); obs.set(+t.slice(0, k), parse(t.slice(k + 1))); }

  const repList = Array.isArray(q.rep) ? q.rep.map(r => ({ obs: r.obs, az: r.az, dist: r.dist, group: r.group }))
    : (q.rep || "").split(",").filter(Boolean).map(t => { const [o, az, d, g] = t.split(":"); return { obs: o, az, dist: d, group: g }; });
  repList.forEach((x, n) => {
    const r = { obs: +x.obs }, az = numOrNull(x.az), d = numOrNull(x.dist), g = numOrNull(x.group);
    if (az != null) r.az = az; if (d != null) r.dist = d; if (g != null) r.group = g;
    if (r.az == null && r.dist == null) throw new Error(`보고 ${n + 1}: 방위각 또는 거리 필요`);
    reps.set(n + 1, r);
  });

  const ammoId = q.ammo ? String(q.ammo) : null;
  const ammoKey = ammoId && Object.keys(AMMO).find(k => !k.startsWith("_") && (k === ammoId || k.toUpperCase() === ammoId.toUpperCase()));
  const ammo = ammoKey ? { id: ammoKey, ...AMMO[ammoKey] } : null;
  if (ammoId && !ammo) issues.push(`탄종 미등록: ${ammoId} (등록: ${Object.keys(AMMO).filter(k => !k.startsWith("_")).join(", ")})`);

  const tin = Array.isArray(q.targets) ? q.targets : String(q.tg || "").split(",").filter(Boolean).map(t => { const k = t.indexOf(":"); return k < 0 ? { pos: t } : { id: t.slice(0, k), pos: t.slice(k + 1) }; });
  const fin = Array.isArray(q.friendlies) ? q.friendlies : String(q.fr || "").split(",").filter(Boolean).map(t => { const [id, pos, kind, safeKm] = t.split(":"); return { id, pos, kind, safeKm }; });
  const friendlies = fin.map(f => ({ id: String(f.id ?? "?"), pos: parse(String(f.pos)), kind: f.kind ?? null, safeKm: numOrNull(f.safeKm) }));
  const shots = normShots(q.shots);

  const tol = +(q.tol || 0.3), maxT = +(q.max || 20);
  const groups = new Map(), pool = new Map();
  for (const [i, r] of reps) { if (r.group != null) { if (!groups.has(r.group)) groups.set(r.group, new Map()); groups.get(r.group).set(i, r); } else pool.set(i, r); }
  const direct = tin.map(t => {
    const id = t.id == null || t.id === "" ? null : String(t.id), qd = t.quad == null || t.quad === "" ? null : String(t.quad).toLowerCase();
    if (qd == null) return { id, ps: [parse(String(t.pos))] };
    const pos = String(t.pos).replace(QUAD_SUFFIX, "");
    if (qd === "all" || qd === "전체") return { id, ps: [1, 2, 3, 4].map(k => parse(`${pos} Q${k}`)) };
    if (!/^[1-4]$/.test(qd)) throw new Error(`분면은 1~4 또는 all: ${t.quad}`);
    return { id, ps: [parse(`${pos} Q${qd}`)] };
  });
  const used = new Set([...groups.keys(), ...direct.map(d => d.id).filter(x => x != null)].map(String));
  let nextN = 1; const nextFree = () => { while (used.has(String(nextN))) nextN++; used.add(String(nextN)); return nextN; };

  const entries = []; // {num, sub, p, support, alt}
  for (const g of [...groups.keys()].sort((a, b) => a - b)) {
    const { targets: ts, issues: is } = findTargets(obs, groups.get(g), tol, 1);
    issues.push(...is.map(s => `${s} (그룹 ${g})`));
    if (!ts.length) issues.push(`표적 ${g}: 후보 없음. 교차 데이터 부족`);
    const labels = ts.map((_, k) => ts.length > 1 ? `${g}-${k + 1}` : `${g}`);
    ts.forEach((t, k) => entries.push({ num: g, sub: ts.length > 1 ? k + 1 : null, p: t.p, support: t.support, alt: ts.length > 1 ? `(표적 ${labels.join(", ")} 중 택일)` : null }));
  }
  const { targets: pts, issues: pis } = findTargets(obs, pool, tol, maxT);
  issues.push(...pis);
  const nums = pts.map(() => nextFree()), sets = {};
  pts.forEach((t, k) => { if (t.set != null) (sets[t.set] ||= []).push(nums[k]); });
  pts.forEach((t, k) => entries.push({ num: nums[k], sub: null, p: t.p, support: t.support, alt: t.set != null ? `(표적 ${sets[t.set].join("·")} 중 택일)` : null }));
  for (const d of direct) { const num = d.id ?? nextFree(); for (const p of d.ps) entries.push({ num, sub: null, p, support: null, alt: null, quad: p.quad ?? null }); }
  entries.sort((a, b) => cmpNum(a.num, b.num) || (a.sub || 0) - (b.sub || 0) || (a.quad || 0) - (b.quad || 0));

  const lines = [], warns = [], noJudge = new Set();
  for (const e of entries) {
    const label = e.sub != null ? `${e.num}-${e.sub}` : String(e.num), qlabel = e.quad ? ` ${e.quad}사분면` : "";
    if (q.target != null && q.target !== "" && String(q.target) !== String(e.num) && String(q.target) !== label) continue;
    const r = dist(base, e.p), f = firing(r, q.charge ? +q.charge : null, ammo);
    const sol = hooks.applyCorrection({ az: azOf(base, e.p), range: r, charge: f.c ?? null, elev: f.e ?? null }, { target: label, base, p: e.p, ammo: ammoKey || null, shots }) || { az: azOf(base, e.p), charge: f.c ?? null, elev: f.e ?? null };
    let s = `표적 ${label}${qlabel}. 방위각 ${fmtAz(sol.az)}도. ` + (sol.charge != null ? `장약 ${sol.charge}, 고각 ${rd(sol.elev)}도.` : `제원 산출 불가(${f.why}).`);
    if (q.all) s += " 타 장약: " + Object.entries(f.all).filter(([c]) => +c !== f.c).map(([c, el]) => `${c}번 ${rd(el)}도`).join(", ") + ".";
    if (e.alt) s += ` ${e.alt}`;
    lines.push(s + ` [좌표 ${e.quad ? `${e.p.cell} ${e.quad}사분면` : fmt(e.p)}, 거리 ${r.toFixed(2)}km${e.support ? `, 근거 ${e.support.length}건` : ""}]`);
    for (const fr of friendlies) {
      const thr = [ammo?.blastRadiusKm, fr.safeKm].filter(v => v != null);
      if (!thr.length) { noJudge.add(fr.id); continue; }
      const d = dist(e.p, fr.pos);
      if (d <= Math.max(...thr) + 1e-9) warns.push(`아군 근접 경고: ${fr.id} ${d.toFixed(2)}km (표적 ${label}${qlabel})`);
    }
  }
  for (const id of noJudge) warns.push(`아군 근접 판정 불가: ${id} (안전거리·폭발반경 미설정)`);
  return "IRON NEST 게임 (가상 좌표 · 실제 지리·무기 무관)\n" + ([...lines, ...warns, ...issues].join("\n") || "후보 없음. 교차 데이터 부족.");
}

// 도구 호출(JSON 인자) → run(). 로컬 MCP·Worker 가 공통으로 쓴다. 첫 줄 안내문은 제거.
function runArgs(a = {}) {
  const q = { base: a.base, obs: a.observers || [], rep: a.reports || [], targets: a.targets, friendlies: a.friendlies, ammo: a.ammo, digits: a.digits, shots: a.shots };
  if (a.charge) q.charge = String(a.charge);
  if (a.all_charges) q.all = "1";
  if (a.target != null) q.target = String(a.target);
  if (a.base != null) q.base = String(a.base);
  return run(q).replace(/^IRON NEST 게임[^\n]*\n/, "");
}

// MCP 도구 정의 (JSON Schema). 로컬 MCP·Worker 가 이것을 그대로 노출한다.
const toolSpec = {
  name: "solve",
  description: "IRON NEST 게임(가상 좌표) 표적 교차점 탐색 + 포 제원 계산. 실제 지리·무기와 무관. 계산할 때마다 등록된 데이터 전체를 넘기고, 응답 텍스트를 그대로 음성 전달할 것. 응답에 없는 값은 만들지 않는다. " +
    "그룹 사격: reports 에 group(=표적 번호)을 주면 그룹별로 독립 계산해 표적 번호=그룹 번호로 출력. 좌표 직접 제원: targets 만 주면(observers/reports 생략 가능) base 에서 각 표적 좌표까지 방위각·장약·고각을 계산.",
  inputSchema: {
    type: "object",
    properties: {
      base: { type: "string", description: '포 기준 위치 예 "E5 0-0"' },
      observers: { type: "array", description: "관측반 위치 (표적 좌표 직접 제원이면 생략 가능)", items: { type: "object", properties: { id: { type: "number" }, pos: { type: "string" } }, required: ["id", "pos"] } },
      reports: {
        type: "array", description: "관측 보고. az(방위각 도)·dist(km) 중 하나 이상. group 을 주면 같은 group 끼리만 교차(표적 번호=group). group 없으면 전체 풀에서 처리. 개수 제한 없음",
        items: { type: "object", properties: { obs: { type: "number" }, az: { type: "number" }, dist: { type: "number" }, group: { type: "number", description: "표적(그룹) 번호" } }, required: ["obs"] },
      },
      targets: { type: "array", description: "표적 좌표를 직접 아는 경우. 관측 계산 없이 제원만 산출. id 생략 시 빈 번호 자동 부여. 정밀사격: 격자(또는 0.1km 칸)를 4분면으로 나눠 한 분면의 중심을 조준한다 (1=북동, 2=북서, 3=남서, 4=남동)", items: { type: "object", properties: { id: { type: "number" }, pos: { type: "string", description: '예 "B8 8-5". 분면 지정: "I6 Q1"(1km 격자의 1분면), "I6 1사분면", "B8 8-5 Q3"(0.1km 칸의 3분면)' }, quad: { type: ["number", "string"], description: '분면 1~4 또는 "all"(4개 분면 전부 각각 계산). pos 에 분면이 없으면 pos 를 그 격자로 본다 (예 pos "I6", quad 2)' } }, required: ["pos"] } },
      friendlies: { type: "array", description: "아군/민간 위치. 표적과의 거리가 안전거리(safeKm) 또는 탄종 폭발반경 이내면 경고만 추가(계산은 막지 않음)", items: { type: "object", properties: { id: { type: "string" }, pos: { type: "string" }, kind: { type: "string" }, safeKm: { type: "number" } }, required: ["id", "pos"] } },
      ammo: { type: "string", description: "탄종 id (예 AP, H, 광범위 폭탄). 탄종 데이터는 사용자가 제공한 값만 사용" },
      digits: { type: "number", description: "방위각·고각 소수 자릿수 (기본 1, 0~4). 반올림은 엔진이 처리하니 직접 근사하지 말 것" },
      charge: { type: "number", description: "특정 장약 1~6. 생략하면 최소 장약" },
      all_charges: { type: "boolean", description: "true면 타 장약 고각도 함께" },
      target: { type: "number", description: "해당 표적 번호만 (그룹 후보는 번호 전체)" },
    },
    required: ["base"],
  },
};

exports.handler = async ev => {
  let body; try { body = run(ev.queryStringParameters || {}); } catch (e) { body = `오류: ${e.message}`; }
  return { statusCode: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }, body };
};
exports.run = run;
exports.runArgs = runArgs;
exports.toolSpec = toolSpec;
exports.hooks = hooks;
