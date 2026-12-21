import assert from "node:assert/strict";
import { test } from "node:test";
import { readConfig } from "../src/config.ts";

const base = {
  MCP_BEARER_TOKEN: "t".repeat(32),
  GHOST_URL: "http://ghost:2368",
  GHOST_ADMIN_KEY: "64f1a2b3c4d5e6f708192a3b:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  GHOST_PUBLIC_URL: "https://blog.example.com/",
};

test("GHOST_PUBLIC_URL is required and has no default domain", () => {
  const { GHOST_PUBLIC_URL, ...rest } = base;
  assert.throws(() => readConfig(rest), /GHOST_PUBLIC_URL/);
});

test("a short bearer token or a non-http URL stops startup", () => {
  assert.throws(() => readConfig({ ...base, MCP_BEARER_TOKEN: "short" }), /at least 32/);
  assert.throws(() => readConfig({ ...base, GHOST_PUBLIC_URL: "blog.example.com" }), /GHOST_PUBLIC_URL/);
  assert.throws(() => readConfig({ ...base, MEDIA_BASE_URL: "ftp://media.example.com/" }), /MEDIA_BASE_URL/);
});

test("public URL loses its trailing slash; media base always ends in one", () => {
  const config = readConfig({ ...base, MEDIA_BASE_URL: "https://media.example.com" });
  assert.equal(config.draft.publicUrl, "https://blog.example.com");
  assert.equal(config.draft.mediaBase, "https://media.example.com/");
});

test("MEDIA_BASE_URL is optional and defaults to no image restriction", () => {
  const config = readConfig(base);
  assert.equal(config.draft.mediaBase, undefined);
  assert.equal(config.port, 3000);
  assert.equal(config.rateLimitPerMinute, 30);
});
