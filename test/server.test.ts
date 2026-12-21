import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";

const KEY = "64f1a2b3c4d5e6f708192a3b:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const TOKEN = "t".repeat(40);
const MCP_PORT = 39211;
const GHOST_PORT = 39212;
const received: { method: string; url: string; body: string }[] = [];
let ghost: Server;
let child: ChildProcess;

before(async () => {
  ghost = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ method: req.method ?? "", url: req.url ?? "", body });
      res.setHeader("Content-Type", "application/json");
      if (req.url?.includes("/tags/")) return res.end(JSON.stringify({ tags: [{ id: "t1", name: "erd", slug: "erd" }] }));
      const key = req.url?.includes("/admin/pages/") ? "pages" : "posts";
      if (req.method === "POST") {
        const post = JSON.parse(body)[key][0];
        return res.end(JSON.stringify({ [key]: [{ id: "64f1a2b3c4d5e6f708192a3c", title: post.title, slug: "s", status: post.status, updated_at: "u" }] }));
      }
      res.end(JSON.stringify({ [key]: [] }));
    });
  }).listen(GHOST_PORT);
  child = spawn(process.execPath, ["src/server.ts"], {
    env: { ...process.env, PORT: String(MCP_PORT), MCP_BEARER_TOKEN: TOKEN, GHOST_URL: `http://127.0.0.1:${GHOST_PORT}`, GHOST_ADMIN_KEY: KEY, GHOST_PUBLIC_URL: "https://blog.example.com", MEDIA_BASE_URL: "https://media.example.com" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve) => child.stdout!.on("data", (d) => String(d).includes("listening") && resolve()));
});

after(() => {
  child.kill();
  ghost.close();
});

const rpc = (method: string, params: unknown, token: string | null = TOKEN) =>
  fetch(`http://127.0.0.1:${MCP_PORT}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

test("rejects requests without the bearer token", async () => {
  assert.equal((await rpc("tools/list", {}, null)).status, 401);
  assert.equal((await rpc("tools/list", {}, "wrong")).status, 401);
});

test("exposes exactly the draft-only post and page tools", async () => {
  const response = await rpc("tools/list", {});
  assert.equal(response.status, 200);
  const names = (await response.json()).result.tools.map((t: any) => t.name).sort();
  assert.deepEqual(names, [
    "create_draft",
    "create_page_draft",
    "list_drafts",
    "list_page_drafts",
    "list_tags",
    "update_draft",
    "update_page_draft",
  ]);
});

test("tool descriptions name the configured media base, not a hard-coded domain", async () => {
  const tools = (await (await rpc("tools/list", {})).json()).result.tools;
  const create = tools.find((t: any) => t.name === "create_draft");
  assert.match(create.description, /under https:\/\/media\.example\.com\//);
});

test("create_page_draft over MCP reaches the Ghost pages endpoint as a draft", async () => {
  const response = await rpc("tools/call", {
    name: "create_page_draft",
    arguments: { title: "Tentang", markdown: "isi", status: "published" },
  });
  const result = (await response.json()).result;
  assert.equal(result.isError, undefined);
  assert.match(JSON.parse(result.content[0].text).edit_url, /\/ghost\/#\/editor\/page\//);
  const request = received.filter((r) => r.method === "POST").at(-1)!;
  assert.ok(request.url.startsWith("/ghost/api/admin/pages/"));
  assert.equal(JSON.parse(request.body).pages[0].status, "draft");
});

test("create_draft over MCP reaches Ghost as a draft and ignores a smuggled status", async () => {
  const response = await rpc("tools/call", {
    name: "create_draft",
    arguments: { title: "Uji", markdown: "isi", tags: ["erd"], status: "published" },
  });
  const result = (await response.json()).result;
  assert.equal(result.isError, undefined);
  assert.equal(JSON.parse(result.content[0].text).status, "draft");
  const post = received.filter((r) => r.method === "POST" && r.url.startsWith("/ghost/api/admin/posts/")).map((r) => JSON.parse(r.body).posts[0]).at(-1);
  assert.equal(post.status, "draft");
});

test("an unknown tag comes back as a tool error, not a crash", async () => {
  const response = await rpc("tools/call", { name: "create_draft", arguments: { title: "Uji", markdown: "isi", tags: ["tidak-ada"] } });
  const result = (await response.json()).result;
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Unknown tag/);
});

test("GET /mcp is not allowed and /healthz needs no token", async () => {
  const get = await fetch(`http://127.0.0.1:${MCP_PORT}/mcp`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  assert.equal(get.status, 405);
  assert.equal((await fetch(`http://127.0.0.1:${MCP_PORT}/healthz`)).status, 200);
});
