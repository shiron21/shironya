// IRON NEST 원격 MCP 서버 (Cloudflare Worker). 무인증·무상태, JSON 응답(SSE 아님).
// 계산은 netlify/functions/solve.js 의 run() 을 그대로 재사용한다.
import solve from "../../netlify/functions/solve.js";

const NOTICE = /^IRON NEST 게임[^\n]*\n/; // run() 의 첫 줄 안내문 제거 (관제 프롬프트: 첫 줄 안내문 없음)

const TOOL = {
  name: "solve",
  description: "IRON NEST 게임(가상 좌표) 표적 교차점 탐색 + 포 제원 계산. 실제 지리·무기와 무관. 응답 텍스트를 그대로 음성 전달할 것.",
  inputSchema: {
    type: "object",
    properties: {
      base: { type: "string", description: '포 기준 위치 예 "E5 0-0"' },
      observers: {
        type: "array", description: "관측반 위치",
        items: { type: "object", properties: { id: { type: "number" }, pos: { type: "string" } }, required: ["id", "pos"] },
      },
      reports: {
        type: "array", description: "관측 보고. az(방위각 도)·dist(km) 중 하나 이상. 개수 제한 없음",
        items: { type: "object", properties: { obs: { type: "number" }, az: { type: "number" }, dist: { type: "number" } }, required: ["obs"] },
      },
      charge: { type: "number", description: "특정 장약 1~6. 생략하면 최소 장약" },
      all_charges: { type: "boolean", description: "true면 타 장약 고각도 함께" },
      target: { type: "number", description: "해당 표적 번호만" },
    },
    required: ["base", "observers", "reports"],
  },
};

export function callSolve(a = {}) {
  const sp = s => String(s ?? "").trim().replace(/ +/g, "_");
  const q = {
    base: sp(a.base),
    obs: (a.observers || []).map(o => `${o.id}:${sp(o.pos)}`).join(","),
    rep: (a.reports || []).map(r => `${r.obs}:${r.az ?? ""}:${r.dist ?? ""}`).join(","),
  };
  if (a.charge) q.charge = String(a.charge);
  if (a.all_charges) q.all = "1";
  if (a.target) q.target = String(a.target);
  return solve.run(q).replace(NOTICE, "");
}

const json = (body, status = 200) =>
  new Response(body == null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" },
  });

function handle(m) {
  const { id, method, params = {} } = m || {};
  const ok = result => ({ jsonrpc: "2.0", id, result });
  const err = (code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (!m || m.jsonrpc !== "2.0" || typeof method !== "string") return err(-32600, "Invalid Request");
  if (id === undefined) return null; // notification
  switch (method) {
    case "initialize":
      return ok({
        protocolVersion: params.protocolVersion || "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "iron-nest", version: "1.0.0" },
      });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: [TOOL] });
    case "tools/call": {
      if (params.name !== "solve") return err(-32602, `Unknown tool: ${params.name}`);
      try { return ok({ content: [{ type: "text", text: callSolve(params.arguments) }] }); }
      catch (e) { return ok({ content: [{ type: "text", text: `오류: ${e.message}` }], isError: true }); }
    }
    default: return err(-32601, `Method not found: ${method}`);
  }
}

export default {
  async fetch(req) {
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: {
        "access-control-allow-origin": "*", "access-control-allow-methods": "POST",
        "access-control-allow-headers": "content-type, accept, mcp-protocol-version, mcp-session-id",
      } });
    if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
    let body;
    try { body = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); }
    if (Array.isArray(body)) {
      const out = body.map(handle).filter(Boolean);
      return out.length ? json(out) : json(null, 202);
    }
    const r = handle(body);
    return r ? json(r) : json(null, 202);
  },
};
