import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { run } = require("../netlify/functions/solve.js");

const server = new McpServer({ name: "iron-nest", version: "1.0.0" });
server.tool(
  "solve",
  "IRON NEST 게임(가상 좌표) 표적 교차점 탐색 + 포 제원 계산. 실제 지리·무기와 무관. 응답 텍스트를 그대로 음성 전달할 것.",
  {
    base: z.string().describe('포 기준 위치 예 "E5 0-0"'),
    observers: z.array(z.object({ id: z.number(), pos: z.string() })).describe("관측반 위치"),
    reports: z.array(z.object({ obs: z.number(), az: z.number().optional(), dist: z.number().optional() })).describe("관측 보고. az(방위각 도)·dist(km) 중 하나 이상. 개수 제한 없음"),
    charge: z.number().optional().describe("특정 장약 1~6. 생략하면 최소 장약"),
    all_charges: z.boolean().optional().describe("true면 타 장약 고각도 함께"),
    target: z.number().optional().describe("해당 표적 번호만"),
  },
  async ({ base, observers, reports, charge, all_charges, target }) => {
    try {
      const q = {
        base: base.replace(/ /g, "_"),
        obs: observers.map(o => `${o.id}:${o.pos.replace(/ /g, "_")}`).join(","),
        rep: reports.map(r => `${r.obs}:${r.az ?? ""}:${r.dist ?? ""}`).join(","),
      };
      if (charge) q.charge = String(charge);
      if (all_charges) q.all = "1";
      if (target) q.target = String(target);
      return { content: [{ type: "text", text: run(q) }] };
    } catch (e) {
      return { content: [{ type: "text", text: `오류: ${e.message}` }], isError: true };
    }
  }
);
await server.connect(new StdioServerTransport());
