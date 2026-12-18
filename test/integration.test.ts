// Runs only against a real Ghost: GHOST_URL=http://127.0.0.1:2368 GHOST_ADMIN_KEY=<id>:<secret> npm run test:integration
// Use a throwaway Ghost. The test creates posts and pages and deletes them again.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createDraft, listDrafts, listTags, updateDraft, ValidationError } from "../src/drafts.ts";
import { GhostClient, makeToken } from "../src/ghost-client.ts";

const url = process.env.GHOST_URL;
const key = process.env.GHOST_ADMIN_KEY;
const skip = !url || !key;
const config = { mediaBase: "https://media.erdbuilderpro.com/", publicUrl: url ?? "http://127.0.0.1:2368" };
const created: string[] = [];
const createdPages: string[] = [];

const client = skip ? (undefined as unknown as GhostClient) : new GhostClient({ baseUrl: url!, adminKey: key!, forwardProto: process.env.GHOST_FORWARD_PROTO });

const rawAdmin = (method: string, path: string, body?: unknown) =>
  fetch(`${url}/ghost/api/admin${path}`, {
    method,
    headers: { Authorization: `Ghost ${makeToken(key!)}`, "Accept-Version": "v6.0", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

after(async () => {
  if (skip) return;
  for (const id of created) await rawAdmin("DELETE", `/posts/${id}/`);
  for (const id of createdPages) await rawAdmin("DELETE", `/pages/${id}/`);
});

test("lists the existing tags", { skip }, async () => {
  const names = (await listTags(client)).map((t) => t.name);
  assert.ok(names.includes("erd"));
});

test("creates a draft with mapped tags and rendered HTML", { skip }, async () => {
  const result = await createDraft(client, config, {
    title: "Spike: draft uji",
    markdown: "# Judul\n\nIsi **tebal** <script>x()</script>",
    tags: ["erd", "sql"],
    custom_excerpt: "Ringkasan uji",
    meta_title: "Meta uji",
    meta_description: "Deskripsi uji",
  });
  created.push(result.id);
  assert.equal(result.status, "draft");
  const post = (await (await rawAdmin("GET", `/posts/${result.id}/?formats=html&include=tags`)).json()).posts[0];
  assert.equal(post.status, "draft");
  assert.deepEqual(post.tags.map((t: any) => t.name).sort(), ["erd", "sql"]);
  assert.ok(post.html.includes("<strong>tebal</strong>"));
  assert.ok(!post.html.includes("<script"));
  assert.equal(post.custom_excerpt, "Ringkasan uji");
  assert.equal(post.meta_title, "Meta uji");
});

test("updates a draft and keeps it a draft", { skip }, async () => {
  const { id } = await createDraft(client, config, { title: "Spike: sebelum", markdown: "awal" });
  created.push(id);
  const updated = await updateDraft(client, config, { id, title: "Spike: sesudah", markdown: "akhir", tags: ["normalisasi"] });
  assert.equal(updated.title, "Spike: sesudah");
  assert.equal(updated.status, "draft");
  const post = (await (await rawAdmin("GET", `/posts/${id}/?formats=html&include=tags`)).json()).posts[0];
  assert.ok(post.html.includes("akhir"));
  assert.deepEqual(post.tags.map((t: any) => t.name), ["normalisasi"]);
});

test("list_drafts includes the new drafts", { skip }, async () => {
  const drafts = await listDrafts(client, config);
  assert.ok(drafts.some((d) => created.includes(d.id)));
});

test("update_draft refuses a post that was published", { skip }, async () => {
  const { id } = await createDraft(client, config, { title: "Spike: akan terbit", markdown: "isi" });
  created.push(id);
  const current = (await (await rawAdmin("GET", `/posts/${id}/`)).json()).posts[0];
  const publish = await rawAdmin("PUT", `/posts/${id}/`, { posts: [{ status: "published", updated_at: current.updated_at }] });
  assert.equal(publish.status, 200);
  await assert.rejects(() => updateDraft(client, config, { id, title: "Tidak boleh" }), (e: Error) => e instanceof ValidationError && e.message.includes("not a draft"));
  const after = (await (await rawAdmin("GET", `/posts/${id}/`)).json()).posts[0];
  assert.equal(after.title, "Spike: akan terbit");
});

test("creates, lists and updates a page draft and refuses a published page", { skip }, async () => {
  const { id, status, edit_url } = await createDraft(client, config, { title: "Spike: halaman", markdown: "awal **tebal**", tags: ["erd"] }, "pages");
  createdPages.push(id);
  assert.equal(status, "draft");
  assert.match(edit_url, /\/ghost\/#\/editor\/page\//);
  const page = (await (await rawAdmin("GET", `/pages/${id}/?formats=html&include=tags`)).json()).pages[0];
  assert.equal(page.status, "draft");
  assert.ok(page.html.includes("<strong>tebal</strong>"));
  assert.deepEqual(page.tags.map((t: any) => t.name), ["erd"]);
  assert.ok((await listDrafts(client, config, "pages")).some((d) => d.id === id));
  assert.ok(!(await listDrafts(client, config)).some((d) => d.id === id));

  const updated = await updateDraft(client, config, { id, title: "Spike: halaman baru" }, "pages");
  assert.equal(updated.title, "Spike: halaman baru");
  assert.equal(updated.status, "draft");

  const current = (await (await rawAdmin("GET", `/pages/${id}/`)).json()).pages[0];
  const publish = await rawAdmin("PUT", `/pages/${id}/`, { pages: [{ status: "published", updated_at: current.updated_at }] });
  assert.equal(publish.status, 200);
  await assert.rejects(() => updateDraft(client, config, { id, title: "Tidak boleh" }, "pages"), (e: Error) => e instanceof ValidationError && e.message.includes("not a draft"));
});
