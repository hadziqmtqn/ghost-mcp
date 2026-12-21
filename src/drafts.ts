import { z } from "zod";
import { GhostError, type GhostClient, type GhostResource } from "./ghost-client.ts";
import { renderMarkdown } from "./markdown.ts";

export interface DraftConfig {
  /** Public Ghost URL without a trailing slash, used for edit links. */
  publicUrl: string;
  /** When set (ending in "/"), feature_image must start with it. When unset, any URL is accepted. */
  mediaBase?: string;
}

const optionalFields = {
  custom_excerpt: z.string().max(300).optional(),
  meta_title: z.string().max(300).optional(),
  meta_description: z.string().max(500).optional(),
  feature_image: z.string().url().max(2000).optional(),
  feature_image_alt: z.string().max(191).optional(),
  tags: z.array(z.string().min(1).max(191)).max(5).optional(),
};

export const createDraftShape = {
  title: z.string().min(1).max(255),
  markdown: z.string().min(1).max(200_000),
  ...optionalFields,
};

export const updateDraftShape = {
  id: z.string().regex(/^[0-9a-f]{24}$/i, "id must be a 24-character Ghost id"),
  title: z.string().min(1).max(255).optional(),
  markdown: z.string().min(1).max(200_000).optional(),
  ...optionalFields,
};

type Fields = {
  title?: string;
  markdown?: string;
  custom_excerpt?: string;
  meta_title?: string;
  meta_description?: string;
  feature_image?: string;
  feature_image_alt?: string;
  tags?: string[];
};

export class ValidationError extends Error {}

function checkFeatureImage(url: string | undefined, mediaBase: string | undefined): void {
  if (url === undefined) return;
  if (mediaBase !== undefined) {
    if (!url.startsWith(mediaBase)) throw new ValidationError(`feature_image must start with ${mediaBase}`);
    return;
  }
  // Without an allowlist, still refuse javascript:, data: and plain-http URLs.
  if (new URL(url).protocol !== "https:") throw new ValidationError("feature_image must be an https URL");
}

async function resolveTags(client: GhostClient, names: string[] | undefined): Promise<{ id: string }[] | undefined> {
  if (names === undefined) return undefined;
  const known = await client.listTags();
  const byName = new Map(known.map((t) => [t.name.toLowerCase(), t]));
  const unknown = names.filter((n) => !byName.has(n.toLowerCase()));
  if (unknown.length > 0) {
    const valid = known.map((t) => t.name).join(", ");
    throw new ValidationError(`Unknown tag(s): ${unknown.join(", ")}. Existing tags: ${valid}`);
  }
  return names.map((n) => ({ id: byName.get(n.toLowerCase())!.id }));
}

async function buildPayload(client: GhostClient, fields: Fields, config: DraftConfig): Promise<Record<string, unknown>> {
  checkFeatureImage(fields.feature_image, config.mediaBase);
  const payload: Record<string, unknown> = {};
  if (fields.title !== undefined) payload.title = fields.title;
  if (fields.markdown !== undefined) payload.html = renderMarkdown(fields.markdown);
  for (const key of ["custom_excerpt", "meta_title", "meta_description", "feature_image", "feature_image_alt"] as const) {
    if (fields[key] !== undefined) payload[key] = fields[key];
  }
  const tags = await resolveTags(client, fields.tags);
  if (tags !== undefined) payload.tags = tags;
  return payload;
}

const editorKind: Record<GhostResource, string> = { posts: "post", pages: "page" };
const itemName: Record<GhostResource, string> = { posts: "Post", pages: "Page" };

const editUrl = (config: DraftConfig, id: string, resource: GhostResource): string =>
  `${config.publicUrl.replace(/\/+$/, "")}/ghost/#/editor/${editorKind[resource]}/${id}`;

export async function createDraft(
  client: GhostClient,
  config: DraftConfig,
  input: Fields & { title: string; markdown: string },
  resource: GhostResource = "posts",
) {
  const payload = await buildPayload(client, input, config);
  // The status is set here and nowhere in the input schema, so a caller cannot publish.
  const post = await client.createPost({ ...payload, status: "draft" }, resource);
  return { id: post.id, title: post.title, status: post.status, edit_url: editUrl(config, post.id, resource) };
}

export async function updateDraft(
  client: GhostClient,
  config: DraftConfig,
  input: Fields & { id: string },
  resource: GhostResource = "posts",
) {
  const { id, ...fields } = input;
  const current = await client.getPost(id, resource);
  if (current.status !== "draft") {
    throw new ValidationError(`${itemName[resource]} ${id} is ${current.status}, not a draft. Only drafts can be changed here.`);
  }
  const payload = await buildPayload(client, fields, config);
  if (Object.keys(payload).length === 0) throw new ValidationError("Nothing to update");
  // status is never sent, so an update cannot publish or unpublish.
  const post = await client.updatePost(id, { ...payload, updated_at: current.updated_at }, resource);
  return { id: post.id, title: post.title, status: post.status, edit_url: editUrl(config, post.id, resource) };
}

export async function listDrafts(client: GhostClient, config: DraftConfig, resource: GhostResource = "posts") {
  const drafts = await client.listDrafts(resource);
  return drafts.map((p) => ({ id: p.id, title: p.title, updated_at: p.updated_at, edit_url: editUrl(config, p.id, resource) }));
}

export async function listTags(client: GhostClient) {
  return (await client.listTags()).map((t) => ({ name: t.name, slug: t.slug }));
}

export { GhostError };
