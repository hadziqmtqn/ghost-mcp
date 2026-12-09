import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { checkBearer, createRateLimiter } from "./auth.ts";
import { GhostClient } from "./ghost-client.ts";
import { buildServer } from "./tools.ts";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

const bearer = requireEnv("MCP_BEARER_TOKEN");
if (bearer.length < 32) throw new Error("MCP_BEARER_TOKEN must be at least 32 characters");

const client = new GhostClient({
  baseUrl: requireEnv("GHOST_URL"),
  adminKey: requireEnv("GHOST_ADMIN_KEY"),
  forwardProto: process.env.GHOST_FORWARD_PROTO || undefined,
});
const config = {
  mediaBase: process.env.MEDIA_BASE_URL ?? "https://media.erdbuilderpro.com/",
  publicUrl: process.env.GHOST_PUBLIC_URL ?? "https://blog.erdbuilderpro.com",
};
const allowed = createRateLimiter(Number(process.env.RATE_LIMIT_PER_MINUTE ?? 30));
const audit = (entry: Record<string, unknown>) => console.log(JSON.stringify({ ts: new Date().toISOString(), ...entry }));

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
  if (!checkBearer(req.headers.authorization, bearer)) return send(res, 401, JSON.stringify({ error: "unauthorized" }));
  if (!allowed()) return send(res, 429, JSON.stringify({ error: "rate limited" }));
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, JSON.stringify({ error: "method not allowed" }));
  }
  try {
    const body = await readBody(req);
    // Stateless: a fresh server and transport per request, nothing kept between calls.
    const mcp = buildServer(client, config, audit);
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

const port = Number(process.env.PORT ?? 3000);
server.listen(port, () => audit({ event: "listening", port }));
