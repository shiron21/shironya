import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const solve = require("../netlify/functions/solve.js"); // 스키마(toolSpec)·계산(runArgs) 모두 엔진과 공유

const server = new Server({ name: "iron-nest", version: "1.1.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [solve.toolSpec] }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  if (params.name !== "solve") return { content: [{ type: "text", text: `오류: 알 수 없는 도구 ${params.name}` }], isError: true };
  try { return { content: [{ type: "text", text: solve.runArgs(params.arguments) }] }; }
  catch (e) { return { content: [{ type: "text", text: `오류: ${e.message}` }], isError: true }; }
});
await server.connect(new StdioServerTransport());
