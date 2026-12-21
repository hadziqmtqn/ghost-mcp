import type { DraftConfig } from "./drafts.ts";

export interface ServerConfig {
  bearer: string;
  ghostUrl: string;
  adminKey: string;
  forwardProto?: string;
  draft: DraftConfig;
  rateLimitPerMinute: number;
  port: number;
}

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function httpUrl(name: string, value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute http(s) URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`${name} must be an absolute http(s) URL`);
  return url;
}

/**
 * Reads and checks the environment once at startup, so a missing or malformed variable stops the
 * process instead of surfacing on the first tool call.
 */
export function readConfig(env: Env): ServerConfig {
  const bearer = required(env, "MCP_BEARER_TOKEN");
  if (bearer.length < 32) throw new Error("MCP_BEARER_TOKEN must be at least 32 characters");

  const ghostUrl = required(env, "GHOST_URL");
  httpUrl("GHOST_URL", ghostUrl);
  const publicUrl = httpUrl("GHOST_PUBLIC_URL", required(env, "GHOST_PUBLIC_URL")).href.replace(/\/+$/, "");

  // A prefix without a trailing slash would also match https://media.example.com.evil.net/.
  const mediaBase = env.MEDIA_BASE_URL ? httpUrl("MEDIA_BASE_URL", env.MEDIA_BASE_URL).href.replace(/\/*$/, "/") : undefined;

  return {
    bearer,
    ghostUrl,
    adminKey: required(env, "GHOST_ADMIN_KEY"),
    forwardProto: env.GHOST_FORWARD_PROTO || undefined,
    draft: { publicUrl, mediaBase },
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE ?? 30),
    port: Number(env.PORT ?? 3000),
  };
}
