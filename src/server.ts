import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { checkBearer, createRateLimiter } from "./auth.ts";
import { readConfig } from "./config.ts";
import { GhostClient } from "./ghost-client.ts";
import { buildServer } from "./tools.ts";

const config = readConfig(process.env);
const client = new GhostClient({ baseUrl: config.ghostUrl, adminKey: config.adminKey, forwardProto: config.forwardProto });
const allowed = createRateLimiter(config.rateLimitPerMinute);
const audit = (entry: Record<string, unknown>) => console.log(JSON.stringify({ ts: new Date().toISOString(), ...entry }));
if (!config.draft.mediaBase) {
  audit({ event: "warning", message: "MEDIA_BASE_URL is not set: feature_image accepts any https URL" });
}

const MAX_BODY = 512 * 1024;

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

const send = (res: ServerResponse, status: number, body: string, type = "application/json") => {
  res.writeHead(status, { "Content-Type": type });
  res.end(body);
};

const server = createServer(async (req, res) => {
  const path = (req.url ?? "").split("?")[0];
  if (path === "/healthz") return send(res, 200, "ok", "text/plain");
  if (path !== "/mcp") return send(res, 404, JSON.stringify({ error: "not found" }));
  if (!checkBearer(req.headers.authorization, config.bearer)) return send(res, 401, JSON.stringify({ error: "unauthorized" }));
  if (!allowed()) return send(res, 429, JSON.stringify({ error: "rate limited" }));
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, JSON.stringify({ error: "method not allowed" }));
  }
  try {
    const body = await readBody(req);
    // Stateless: a fresh server and transport per request, nothing kept between calls.
    const mcp = buildServer(client, config.draft, audit);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void mcp.close();
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (error) {
    audit({ ok: false, error: (error as Error).message });
    if (!res.headersSent) send(res, 400, JSON.stringify({ error: "bad request" }));
  }
});

server.listen(config.port, () => audit({ event: "listening", port: config.port }));
