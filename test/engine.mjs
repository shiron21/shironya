// 로컬 회귀 테스트: node test/engine.mjs  (네트워크 호출 없음)
import { createRequire } from "node:module";
const solve = createRequire(import.meta.url)("../netlify/functions/solve.js");
let fail = 0, n = 0;
const eq = (name, got, want) => {
  n++; const ok = want instanceof RegExp ? want.test(got) : got === want;
  if (!ok) fail++; console.log(ok ? "PASS" : "FAIL", name, ok ? "" : `\n  got:  ${JSON.stringify(got)}\n  want: ${want}`);
};
const lines = t => t.split("\n");
const B = { base: "E5 0-0", observers: [{ id: 1, pos: "I6 0-0" }, { id: 2, pos: "K4 0-0" }] };
const AZ = [{ obs: 1, az: 90 }, { obs: 2, az: 45 }];

// ── 기존 회귀
eq("R1 az+az", solve.runArgs({ ...B, reports: AZ }), "표적 1. 방위각 82.9도. 장약 2, 고각 48.4도. [좌표 M6 0-0, 거리 8.06km, 근거 2건]");
eq("R1 all", solve.runArgs({ ...B, reports: AZ, all_charges: true }), "표적 1. 방위각 82.9도. 장약 2, 고각 48.4도. 타 장약: 3번 32.2도, 4번 24.2도, 5번 19.3도, 6번 16.1도. [좌표 M6 0-0, 거리 8.06km, 근거 2건]");
eq("R2 charge 4", solve.runArgs({ ...B, reports: AZ, charge: 4 }), /^표적 1\. 방위각 82\.9도\. 장약 4, 고각 24\.2도\./);
eq("R2 charge 1 범위 밖", solve.runArgs({ ...B, reports: AZ, charge: 1 }), /사거리 밖 \(유효 1~5km\)/);
const dd = solve.runArgs({ ...B, reports: [{ obs: 1, dist: 4.0 }, { obs: 2, dist: 2.828 }] }).split("\n");
eq("R3 dist+dist 2표적 택일", dd.length === 2 && dd.every(l => l.includes("(표적 1·2 중 택일)")), true);
eq("R-legacy 쿼리형 run()", solve.run({ base: "E5_0-0", obs: "1:I6_0-0,2:K4_0-0", rep: "1:90:,2:45:" }).split("\n")[1], "표적 1. 방위각 82.9도. 장약 2, 고각 48.4도. [좌표 M6 0-0, 거리 8.06km, 근거 2건]");
eq("R-legacy 쿼리형 group(4번째 필드)", solve.run({ base: "E5_0-0", obs: "1:I6_0-0,2:K4_0-0", rep: "1:90::7,2:45::7" }).split("\n")[1], /^표적 7\. 방위각 82\.9도/);

// ── B-1 그룹
const O3 = [...B.observers, { id: 3, pos: "S6 0-0" }];
const g = solve.runArgs({
  base: "E5 0-0", observers: O3,
  reports: [
    { obs: 1, az: 90, group: 1 }, { obs: 2, az: 45, group: 1 },        // 표적 1 → M6 0-0
    { obs: 1, az: 90, group: 2 }, { obs: 2, az: 0, group: 2 },          // 표적 2 → K6 0-0 (I6 에서 동쪽, K4 에서 북쪽)
    { obs: 1, dist: 7.12, group: 3 }, { obs: 3, dist: 6.49, group: 3 }, // 표적 3 → 후보 2개
    { obs: 1, az: 90 }, { obs: 2, az: 45 },                              // 그룹 없음 → 빈 번호(4)
  ],
}).split("\n");
eq("B1 표적1 = 그룹1", g[0], /^표적 1\. .*\[좌표 M6 0-0,/);
eq("B1 표적2 = 그룹2", g[1], /^표적 2\. .*\[좌표 K6 0-0,/);
eq("B1 표적 3-1", g[2], /^표적 3-1\. .*\(표적 3-1, 3-2 중 택일\)/);
eq("B1 표적 3-2", g[3], /^표적 3-2\. .*\(표적 3-1, 3-2 중 택일\)/);
eq("B1 그룹 없는 보고는 번호 4", g[4], /^표적 4\. .*\[좌표 M6 0-0,/);
eq("B1 줄 수 (미매칭 없음)", g.length, 5);
// 거리 보고가 다른 그룹 표적에 흡수되지 않음: 같은 입력을 그룹 없이 돌리면 번호/흡수가 달라진다
const ng = solve.runArgs({ base: "E5 0-0", observers: O3, reports: [{ obs: 1, az: 90 }, { obs: 2, az: 45 }, { obs: 1, dist: 7.12 }, { obs: 3, dist: 6.49 }] });
eq("B1 대조: 그룹 없으면 전체 풀(거리 쌍이 별도 표적/미매칭 처리됨)", ng !== g.slice(0, 4).join("\n"), true);
eq("B1 target=3 은 후보 전부", solve.runArgs({ base: "E5 0-0", observers: O3, reports: [{ obs: 1, dist: 7.12, group: 3 }, { obs: 3, dist: 6.49, group: 3 }], target: 3 }).split("\n").length, 2);
eq("B1 target=3-2 만", solve.runArgs({ base: "E5 0-0", observers: O3, reports: [{ obs: 1, dist: 7.12, group: 3 }, { obs: 3, dist: 6.49, group: 3 }], target: "3-2" }).split("\n").length, 1);
eq("B1 단일 보고 그룹 → 후보 없음 + 미매칭", solve.runArgs({ ...B, reports: [{ obs: 1, az: 90, group: 5 }] }), /미매칭 보고: 1 \(그룹 5\)\n표적 5: 후보 없음/);

// ── B-2 좌표 직접 제원 (B8 8-5 = (1.8, 7.5), 기준 E5 = (4,4) → 거리 4.134, 방위 327.8°, 장약 1, 49.6°)
eq("B2 targets 직접", solve.runArgs({ base: "E5 0-0", targets: [{ pos: "B8 8-5" }] }), "표적 1. 방위각 327.8도. 장약 1, 고각 49.6도. [좌표 B8 8-5, 거리 4.13km]");
eq("B2 id 지정 + 다중", solve.runArgs({ base: "E5 0-0", targets: [{ id: 9, pos: "B8 8-5" }, { pos: "M6 0-0" }] }).split("\n").map(l => l.slice(0, 5)).join("|"), "표적 1.|표적 9.");

// ── B-3 digits (E5 → M6 5-... : (12,5) 방위 82.8749°, 고각 48.3735°)
const d = x => solve.runArgs({ ...B, reports: AZ, digits: x }).split("\n")[0];
eq("B3 digits=2", d(2), /^표적 1\. 방위각 82\.87도\. 장약 2, 고각 48\.37도\./);
eq("B3 digits=0", d(0), /^표적 1\. 방위각 83도\. 장약 2, 고각 48도\./);
eq("B3 기본(1)", d(undefined), /^표적 1\. 방위각 82\.9도\. 장약 2, 고각 48\.4도\./);

// ── A-2 아군 근접 경고
const fr = f => solve.runArgs({ ...B, reports: AZ, friendlies: f });
eq("A2 safeKm 안 → 경고", fr([{ id: "F1", pos: "M6 3-0", kind: "민간", safeKm: 1.0 }]).split("\n")[1], "아군 근접 경고: F1 0.30km (표적 1)");
eq("A2 safeKm 밖 → 경고 없음", fr([{ id: "F2", pos: "M6 9-0", safeKm: 0.5 }]), /^표적 1\.[^\n]*$/);
eq("A2 경계 밖 + 가까운 아군 구분", fr([{ id: "A", pos: "M6 3-0", safeKm: 1 }, { id: "B", pos: "A1 0-0", safeKm: 1 }]).split("\n").filter(l => l.startsWith("아군")).join("|"), "아군 근접 경고: A 0.30km (표적 1)");
eq("A2 기준값 null → 판정 불가 표시(경고 아님)", fr([{ id: "F3", pos: "M6 1-0" }]).split("\n")[1], "아군 근접 판정 불가: F3 (안전거리·폭발반경 미설정)");
eq("A2 경고해도 계산은 그대로", fr([{ id: "F1", pos: "M6 3-0", safeKm: 1 }]).split("\n")[0], "표적 1. 방위각 82.9도. 장약 2, 고각 48.4도. [좌표 M6 0-0, 거리 8.06km, 근거 2건]");

// ── A-1 탄종 (값 null: 알려진 id 는 조용히 통과, 미등록 id 는 알림)
eq("A1 AP(null) → 계산 불변", solve.runArgs({ ...B, reports: AZ, ammo: "AP" }), "표적 1. 방위각 82.9도. 장약 2, 고각 48.4도. [좌표 M6 0-0, 거리 8.06km, 근거 2건]");
eq("A1 미등록 탄종 알림", solve.runArgs({ ...B, reports: AZ, ammo: "XX" }).split("\n")[1], /^탄종 미등록: XX \(등록: HCHE, HE, AP, S\.T\.A\.R, PHOSGENE GAS, SMOKE, TEAR GAS\)/);

// ── A-3 보정 훅: 기본 항등, 교체 시 적용됨 / 사격 기록 정규화
const orig = solve.hooks.applyCorrection;
let seen; solve.hooks.applyCorrection = (sol, ctx) => { seen = ctx; return { ...sol, elev: sol.elev + 1 }; };
eq("A3 훅 교체 시 반영", solve.runArgs({ ...B, reports: AZ, shots: [{ target: 1, result: "근접", devDir: 10, devKm: 0.2 }] }).split("\n")[0], /고각 49\.4도/);
eq("A3 훅 ctx.shots 정규화", JSON.stringify(seen.shots[0]), '{"target":1,"az":null,"charge":null,"elev":null,"ammo":null,"result":"근접","devDir":10,"devKm":0.2}');
solve.hooks.applyCorrection = orig;
eq("A3 기본 훅 = 항등", solve.runArgs({ ...B, reports: AZ, shots: [{ target: 1 }] }).split("\n")[0], /고각 48\.4도/);

// ── A-4 firing_table.json 로 분리됐는지 + toolSpec
eq("A4 firing_table.json 존재/장약 6개", Object.keys(createRequire(import.meta.url)("../netlify/functions/firing_table.json").charges).length, 6);
eq("C toolSpec 입력 필드", ["group", "targets", "friendlies", "ammo", "digits"].every(k => JSON.stringify(solve.toolSpec).includes(`"${k}"`)), true);

// ── 정밀사격 분면 (1=북동 2=북서 3=남서 4=남동, 칸 4등분의 중심 조준; 기준 E5 0-0 은 칸 중앙 (4.05,4.05), I6 격자 원점=(8,5))
const Q = (t) => solve.runArgs({ base: "E5 0-0", targets: [t] }).split("\n");
eq("Q 접미사 Q1", Q({ pos: "I6 Q1" })[0], "표적 1 1사분면. 방위각 70.1도. 장약 1, 고각 60도. [좌표 I6 1사분면, 거리 5.00km]");
eq("Q 접미사 3사분면 = Q3", Q({ pos: "I6 3사분면" })[0], "표적 1 3사분면. 방위각 74.1도. 장약 1, 고각 52.4도. [좌표 I6 3사분면, 거리 4.37km]");
eq("Q quad 필드(pos 는 격자만)", Q({ pos: "I6", quad: 2 })[0], /^표적 1 2사분면\. 방위각 68\.0도\. 장약 1, 고각 54\.4도\./);
eq("Q quad=all → 4줄 1~4 순", Q({ pos: "I6", quad: "all" }).map(l => l.slice(0, 10)).join("|"), "표적 1 1사분면.|표적 1 2사분면.|표적 1 3사분면.|표적 1 4사분면.");
eq("Q 4분면 고각 서로 다름(분면 효과)", new Set(Q({ pos: "I6", quad: "all" }).map(l => l.match(/고각 [\d.]+/)[0])).size, 4);
eq("Q 0.1km 칸의 분면 (B8 8-5 Q1)", Q({ pos: "B8 8-5 Q1" })[0], /^표적 1 1사분면\. .*\[좌표 B8 8-5 1사분면, 거리 4\.14km\]/);
eq("기본=중앙: 격자만(I6) → 1km 격자 중앙 (8.5,5.5)", Q({ pos: "I6" })[0], /^표적 1\. 방위각 71\.9도\. 장약 1, 고각 5\d\.\d도\. \[좌표 I6 5-5, 거리 4\.68km\]/);
eq("Q 잘못된 quad → 오류", (() => { try { Q({ pos: "I6", quad: 5 }); } catch (e) { return e.message; } })(), /분면은 1~4 또는 all/);
eq("Q 아군 경고는 분면 중심 기준", solve.runArgs({ base: "E5 0-0", targets: [{ pos: "I6", quad: "all" }], friendlies: [{ id: "F1", pos: "I6 9-9", safeKm: 0.5 }] }).split("\n").filter(l => l.startsWith("아군")).join("|"), "아군 근접 경고: F1 0.28km (표적 1 1사분면)");
eq("Q 기존 좌표 형식 불변(I6 5-3)", Q({ pos: "I6 5-3" })[0], /\[좌표 I6 5-3, 거리/);

// ── 기본 = 칸 중앙 (IRFCS snapPoint 와 동일) + 탄종 효과반경(IRFCS RADII)
eq("중앙 조준: 0.1km 칸은 +0.05 (기준과 표적이 같은 칸이면 거리 0)", solve.runArgs({ base: "E5 0-0", targets: [{ pos: "E5 0-0" }] }), /제원 산출 불가|사거리 0\.00km/);
eq("중앙 조준: 표시 좌표는 칸 그대로(M6 0-0)", solve.runArgs({ ...B, reports: AZ }), /\[좌표 M6 0-0,/);
const fr2 = (ammo, safeKm) => solve.runArgs({ base: "E5 0-0", targets: [{ pos: "I6 5-3" }], friendlies: [{ id: "F", pos: "I6 9-3", safeKm }], ammo }).split("\n").filter(l => l.startsWith("아군")).join("|");
eq("탄종 HCHE(0.5km): 0.4km 아군 경고", fr2("HCHE", null), "아군 근접 경고: F 0.40km (표적 1)");
eq("탄종 HE(0.25km): 0.4km 아군 경고 없음(판정 불가 아님)", fr2("he", null), "");
eq("탄종 AP + safeKm 0.5 → 큰 쪽 기준 경고", fr2("AP", 0.5), "아군 근접 경고: F 0.40km (표적 1)");
eq("탄종 S.T.A.R(반경 미설정) + 안전거리 없음 → 판정 불가", fr2("S.T.A.R", null), "아군 근접 판정 불가: F (안전거리·폭발반경 미설정)");

console.log(`\n${n - fail}/${n} 통과`); process.exit(fail ? 1 : 0);
