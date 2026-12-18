import { createHmac } from "node:crypto";

const b64url = (input: Buffer | string): string =>
  Buffer.from(input).toString("base64url");

export function parseAdminKey(adminKey: string): { id: string; secret: Buffer } {
  const [id, secretHex, ...rest] = adminKey.split(":");
  if (!id || !secretHex || rest.length > 0 || !/^[0-9a-f]+$/i.test(secretHex)) {
    throw new Error("GHOST_ADMIN_KEY must look like <id>:<hex secret>");
  }
  return { id, secret: Buffer.from(secretHex, "hex") };
}

export function makeToken(adminKey: string, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const { id, secret } = parseAdminKey(adminKey);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT", kid: id }));
  const payload = b64url(JSON.stringify({ iat: nowSeconds, exp: nowSeconds + 300, aud: "/admin/" }));
  const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest();
  return `${header}.${payload}.${b64url(signature)}`;
}

export class GhostError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface GhostClientOptions {
  baseUrl: string;
  adminKey: string;
  forwardProto?: string;
  fetchImpl?: typeof fetch;
}

/** Ghost stores posts and pages with the same fields; only the endpoint and the response key differ. */
export type GhostResource = "posts" | "pages";

export interface GhostPost {
  id: string;
  title: string;
  slug: string;
  status: string;
  updated_at: string;
}

export class GhostClient {
  private readonly baseUrl: string;
  private readonly adminKey: string;
  private readonly forwardProto?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GhostClientOptions) {
    parseAdminKey(options.adminKey);
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.adminKey = options.adminKey;
    this.forwardProto = options.forwardProto;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async request(method: string, path: string, body?: unknown): Promise<any> {
    const headers: Record<string, string> = {
      Authorization: `Ghost ${makeToken(this.adminKey)}`,
      "Accept-Version": "v6.0",
    };
    if (this.forwardProto) headers["X-Forwarded-Proto"] = this.forwardProto;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await this.fetchImpl(`${this.baseUrl}/ghost/api/admin${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text();
    let json: any;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw new GhostError(response.status, `Ghost returned a non-JSON response (HTTP ${response.status})`);
    }
    if (!response.ok) {
      const detail = json?.errors?.[0]?.message ?? "unknown error";
      throw new GhostError(response.status, `Ghost HTTP ${response.status}: ${detail}`);
    }
    return json;
  }

  async listTags(): Promise<{ id: string; name: string; slug: string }[]> {
    const json = await this.request("GET", "/tags/?limit=all&fields=id,name,slug");
    return json.tags ?? [];
  }

  async listDrafts(resource: GhostResource = "posts"): Promise<GhostPost[]> {
    const filter = encodeURIComponent("status:draft");
    const json = await this.request(
      "GET",
      `/${resource}/?filter=${filter}&limit=20&order=updated_at%20desc&fields=id,title,slug,status,updated_at`,
    );
    return json[resource] ?? [];
  }

  async getPost(id: string, resource: GhostResource = "posts"): Promise<GhostPost> {
    const json = await this.request("GET", `/${resource}/${encodeURIComponent(id)}/?fields=id,title,slug,status,updated_at`);
    return json[resource][0];
  }

  async createPost(post: Record<string, unknown>, resource: GhostResource = "posts"): Promise<GhostPost> {
    const json = await this.request("POST", `/${resource}/?source=html`, { [resource]: [post] });
    return json[resource][0];
  }

  async updatePost(id: string, post: Record<string, unknown>, resource: GhostResource = "posts"): Promise<GhostPost> {
    const json = await this.request("PUT", `/${resource}/${encodeURIComponent(id)}/?source=html`, { [resource]: [post] });
    return json[resource][0];
  }
}
