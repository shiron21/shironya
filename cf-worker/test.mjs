// 회귀 테스트: node test.mjs [URL]  (URL 생략 시 worker 핸들러 직접 호출)
import worker from "./src/index.js";
const url = process.argv[2];
const post = async b => {
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) };
  const r = url ? await fetch(url, init) : await worker.fetch(new Request("http://x/", init));
  return { status: r.status, body: r.status === 202 ? null : await r.json() };
};
const call = async a => (await post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "solve", arguments: a } })).body.result.content[0].text;
const base = { base: "E5 0-0", observers: [{ id: 1, pos: "I6 0-0" }, { id: 2, pos: "K4 0-0" }] };
const azr = [{ obs: 1, az: 90 }, { obs: 2, az: 45 }];
let fail = 0;
const eq = (n, got, want) => { const p = want instanceof RegExp ? want.test(got) : got === want; if (!p) fail++; console.log(p ? "PASS" : "FAIL", n, p ? "" : `\n  got:  ${JSON.stringify(got)}\n  want: ${want}`); };
const init = await post({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } } });
eq("initialize echo", init.body.result.protocolVersion, "2025-03-26");
eq("notification 202", (await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
eq("ping", JSON.stringify((await post({ jsonrpc: "2.0", id: 9, method: "ping" })).body.result), "{}");
eq("tools/list", (await post({ jsonrpc: "2.0", id: 2, method: "tools/list" })).body.result.tools.map(t => t.name).join(), "solve");
eq("az+az", await call({ ...base, reports: azr }), "표적 1. 방위각 82.9도. 장약 2, 고각 48.4도. [좌표 M6 0-0, 거리 8.06km, 근거 2건]");
eq("all", await call({ ...base, reports: azr, all_charges: true }), "표적 1. 방위각 82.9도. 장약 2, 고각 48.4도. 타 장약: 3번 32.2도, 4번 24.2도, 5번 19.3도, 6번 16.1도. [좌표 M6 0-0, 거리 8.06km, 근거 2건]");
eq("charge 4", await call({ ...base, reports: azr, charge: 4 }), /^표적 1\. 방위각 82\.9도\. 장약 4, 고각 24\.2도\./);
eq("charge 1", await call({ ...base, reports: azr, charge: 1 }), /사거리 밖 \(유효 1~5km\)/);
const dd = await call({ ...base, reports: [{ obs: 1, dist: 4.0 }, { obs: 2, dist: 2.828 }] });
eq("dist+dist 2 targets", dd.split("\n").filter(l => l.startsWith("표적")).length, 2);
eq("dist+dist 택일", dd.split("\n").every(l => l.includes("(표적 1·2 중 택일)")), true);
console.log(dd);
process.exit(fail ? 1 : 0);
