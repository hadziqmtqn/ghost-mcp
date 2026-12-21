import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { checkBearer, createRateLimiter } from "../src/auth.ts";
import { createDraft, listDrafts, updateDraft, ValidationError } from "../src/drafts.ts";
import { GhostClient, GhostError, makeToken, parseAdminKey } from "../src/ghost-client.ts";
import { renderMarkdown } from "../src/markdown.ts";

const KEY = "64f1a2b3c4d5e6f708192a3b:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const config = { mediaBase: "https://media.example.com/", publicUrl: "https://blog.example.com" };
const POST_ID = "64f1a2b3c4d5e6f708192a3c";

type Call = { method: string; url: string; headers: Record<string, string>; body?: any };

function fakeGhost(options: { postStatus?: string } = {}) {
  const calls: Call[] = [];
  const tags = [
    { id: "t1", name: "erd", slug: "erd" },
    { id: "t2", name: "sql", slug: "sql" },
  ];
  const fetchImpl = (async (url: string, init: any) => {
    const call: Call = { method: init.method, url, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status });
    if (url.includes("/tags/")) return json(200, { tags });
    const key = url.includes("/admin/pages/") ? "pages" : "posts";
    if (init.method === "GET" && url.includes(`/${key}/${POST_ID}/`)) {
      return json(200, { [key]: [{ id: POST_ID, title: "Lama", slug: "lama", status: options.postStatus ?? "draft", updated_at: "2026-12-09T00:00:00.000Z" }] });
    }
    if (init.method === "GET") return json(200, { [key]: [{ id: POST_ID, title: "Lama", slug: "lama", status: "draft", updated_at: "x" }] });
    const post = call.body[key][0];
    return json(200, { [key]: [{ id: POST_ID, title: post.title ?? "Lama", slug: "s", status: post.status ?? "draft", updated_at: "y" }] });
  }) as unknown as typeof fetch;
  const client = new GhostClient({ baseUrl: "http://ghost:2368/", adminKey: KEY, forwardProto: "https", fetchImpl });
  return { client, calls };
}

test("makeToken signs HS256 with the hex-decoded secret and the admin audience", () => {
  const token = makeToken(KEY, 1_000);
  const [h, p, s] = token.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "HS256", typ: "JWT", kid: "64f1a2b3c4d5e6f708192a3b" });
  assert.deepEqual(JSON.parse(Buffer.from(p, "base64url").toString()), { iat: 1000, exp: 1300, aud: "/admin/" });
  const expected = createHmac("sha256", parseAdminKey(KEY).secret).update(`${h}.${p}`).digest("base64url");
  assert.equal(s, expected);
});

test("parseAdminKey rejects malformed keys", () => {
  for (const bad of ["", "abc", "id:nothex!", "a:b:c", "id:"]) assert.throws(() => parseAdminKey(bad));
});

test("requests go to the internal URL with Ghost auth and the forwarded protocol", async () => {
  const { client, calls } = fakeGhost();
  await listDrafts(client, config);
  assert.ok(calls[0].url.startsWith("http://ghost:2368/ghost/api/admin/posts/"));
  assert.match(calls[0].headers.Authorization, /^Ghost [\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(calls[0].headers["X-Forwarded-Proto"], "https");
  assert.equal(calls[0].headers["Accept-Version"], "v6.0");
});

test("createDraft always sends status draft, even if the input tries to set one", async () => {
  const { client, calls } = fakeGhost();
  const result = await createDraft(client, config, { title: "Judul", markdown: "# Halo", status: "published" } as any);
  const post = calls.find((c) => c.method === "POST")!.body.posts[0];
  assert.equal(post.status, "draft");
  assert.equal(result.status, "draft");
  assert.match(result.edit_url, /^https:\/\/blog\.example\.com\/ghost\/#\/editor\/post\//);
});

test("createDraft maps tag names to existing tag ids and rejects unknown tags", async () => {
  const { client, calls } = fakeGhost();
  await createDraft(client, config, { title: "A", markdown: "b", tags: ["ERD", "sql"] });
  assert.deepEqual(calls.find((c) => c.method === "POST")!.body.posts[0].tags, [{ id: "t1" }, { id: "t2" }]);
  await assert.rejects(() => createDraft(client, config, { title: "A", markdown: "b", tags: ["baru"] }), (e: Error) => e instanceof ValidationError && e.message.includes("Existing tags: erd, sql"));
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
});

test("feature_image must come from the media domain", async () => {
  const { client } = fakeGhost();
  await assert.rejects(() => createDraft(client, config, { title: "A", markdown: "b", feature_image: "https://evil.example/x.png" }), ValidationError);
  await createDraft(client, config, { title: "A", markdown: "b", feature_image: "https://media.example.com/content/images/2026/12/a.png" });
});

test("without a media base any https feature_image is accepted, other schemes are not", async () => {
  const { client, calls } = fakeGhost();
  await createDraft(client, { publicUrl: config.publicUrl }, { title: "A", markdown: "b", feature_image: "https://cdn.example.net/a.png" });
  assert.equal(calls.find((c) => c.method === "POST")!.body.posts[0].feature_image, "https://cdn.example.net/a.png");
  for (const bad of ["javascript:alert(1)", "data:image/png;base64,AAAA", "http://169.254.169.254/latest"]) {
    await assert.rejects(() => createDraft(client, { publicUrl: config.publicUrl }, { title: "A", markdown: "b", feature_image: bad }), ValidationError);
  }
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
});

test("updateDraft refuses a published post and sends nothing", async () => {
  const { client, calls } = fakeGhost({ postStatus: "published" });
  await assert.rejects(() => updateDraft(client, config, { id: POST_ID, title: "Baru" }), (e: Error) => e instanceof ValidationError && e.message.includes("not a draft"));
  assert.equal(calls.filter((c) => c.method === "PUT").length, 0);
});

test("updateDraft sends updated_at and never a status", async () => {
  const { client, calls } = fakeGhost();
  await updateDraft(client, config, { id: POST_ID, title: "Baru" });
  const put = calls.find((c) => c.method === "PUT")!;
  assert.equal(put.body.posts[0].updated_at, "2026-12-09T00:00:00.000Z");
  assert.equal("status" in put.body.posts[0], false);
});

test("updateDraft with no fields is rejected", async () => {
  const { client } = fakeGhost();
  await assert.rejects(() => updateDraft(client, config, { id: POST_ID }), ValidationError);
});

test("page drafts use the pages endpoint, always as a draft, with a page edit link", async () => {
  const { client, calls } = fakeGhost();
  const result = await createDraft(client, config, { title: "Tentang", markdown: "isi", status: "published" } as any, "pages");
  const post = calls.find((c) => c.method === "POST")!;
  assert.ok(post.url.startsWith("http://ghost:2368/ghost/api/admin/pages/?source=html"));
  assert.equal(post.body.pages[0].status, "draft");
  assert.equal("posts" in post.body, false);
  assert.equal(result.status, "draft");
  assert.equal(result.edit_url, `https://blog.example.com/ghost/#/editor/page/${POST_ID}`);
  const drafts = await listDrafts(client, config, "pages");
  assert.ok(calls.at(-1)!.url.includes("/admin/pages/?filter=status%3Adraft"));
  assert.equal(drafts[0].edit_url, `https://blog.example.com/ghost/#/editor/page/${POST_ID}`);
});

test("updateDraft on a page sends updated_at and no status to the pages endpoint", async () => {
  const { client, calls } = fakeGhost();
  await updateDraft(client, config, { id: POST_ID, title: "Baru" }, "pages");
  const put = calls.find((c) => c.method === "PUT")!;
  assert.ok(put.url.includes(`/admin/pages/${POST_ID}/`));
  assert.equal(put.body.pages[0].updated_at, "2026-12-09T00:00:00.000Z");
  assert.equal("status" in put.body.pages[0], false);
});

test("updateDraft refuses a published page and sends nothing", async () => {
  const { client, calls } = fakeGhost({ postStatus: "published" });
  await assert.rejects(
    () => updateDraft(client, config, { id: POST_ID, title: "Baru" }, "pages"),
    (e: Error) => e instanceof ValidationError && e.message.startsWith(`Page ${POST_ID} is published`),
  );
  assert.equal(calls.filter((c) => c.method === "PUT").length, 0);
});

test("Ghost errors surface a short message, not the response body", async () => {
  const client = new GhostClient({
    baseUrl: "http://ghost:2368",
    adminKey: KEY,
    fetchImpl: (async () => new Response(JSON.stringify({ errors: [{ message: "Validation failed" }] }), { status: 422 })) as unknown as typeof fetch,
  });
  await assert.rejects(() => client.listTags(), (e: Error) => e instanceof GhostError && e.message === "Ghost HTTP 422: Validation failed");
});

test("markdown cannot smuggle raw HTML", () => {
  const html = renderMarkdown("Halo <script>alert(1)</script>\n\n<iframe src=x></iframe>\n\n**tebal**");
  assert.ok(!html.includes("<script"));
  assert.ok(!html.includes("<iframe"));
  assert.ok(html.includes("<strong>tebal</strong>"));
});

test("checkBearer accepts only the exact token", () => {
  const token = "x".repeat(40);
  assert.equal(checkBearer(`Bearer ${token}`, token), true);
  for (const bad of [undefined, "", "Bearer ", `Bearer ${token}x`, `bearer ${token}`, token]) assert.equal(checkBearer(bad, token), false);
});

test("rate limiter blocks over the limit and resets after a minute", () => {
  let now = 0;
  const allowed = createRateLimiter(2, () => now);
  assert.deepEqual([allowed(), allowed(), allowed()], [true, true, false]);
  now = 61_000;
  assert.equal(allowed(), true);
});
