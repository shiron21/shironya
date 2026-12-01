// IRON NEST 원격 MCP 서버 (Cloudflare Worker). 무인증·무상태, JSON 응답(SSE 아님).
// 계산은 netlify/functions/solve.js 의 run() 을 그대로 재사용한다.
import solve from "../../netlify/functions/solve.js";

const TOOL = solve.toolSpec; // 스키마·계산 모두 solve.js 와 공유 (로컬 MCP 와 동일)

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
      try { return ok({ content: [{ type: "text", text: solve.runArgs(params.arguments) }] }); }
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
