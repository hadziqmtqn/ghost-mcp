import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import pkg from "../package.json" with { type: "json" };
import { GhostClient, GhostError } from "./ghost-client.ts";
import {
  createDraft,
  createDraftShape,
  listDrafts,
  listTags,
  updateDraft,
  updateDraftShape,
  ValidationError,
  type DraftConfig,
} from "./drafts.ts";

type Audit = (entry: Record<string, unknown>) => void;

export function buildServer(client: GhostClient, config: DraftConfig, audit: Audit): McpServer {
  const server = new McpServer({ name: "ghost-mcp", version: pkg.version });
  const imageRule = config.mediaBase
    ? `feature_image must be an already uploaded URL under ${config.mediaBase}.`
    : "feature_image must be an already uploaded https image URL.";

  const run = (tool: string, work: () => Promise<unknown>) => async () => {
    try {
      const result = await work();
      audit({ tool, ok: true, ...(typeof result === "object" && result !== null && "id" in result ? { id: (result as any).id, title: (result as any).title } : {}) });
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    } catch (error) {
      const message =
        error instanceof ValidationError || error instanceof GhostError ? error.message : "Unexpected server error";
      audit({ tool, ok: false, error: message });
      return { isError: true, content: [{ type: "text" as const, text: message }] };
    }
  };

  server.registerTool(
    "list_tags",
    { description: "List the existing Ghost tags. create_draft only accepts these.", inputSchema: {}, annotations: { readOnlyHint: true } },
    run("list_tags", () => listTags(client)),
  );

  server.registerTool(
    "list_drafts",
    { description: "List the 20 most recently updated draft posts (blog posts, not pages).", inputSchema: {}, annotations: { readOnlyHint: true } },
    run("list_drafts", () => listDrafts(client, config)),
  );

  server.registerTool(
    "create_draft",
    {
      description:
        `Create a Ghost draft from Markdown. The post is always a draft; the owner reviews and publishes it in Ghost. Tags must already exist. ${imageRule}`,
      inputSchema: createDraftShape,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => run("create_draft", () => createDraft(client, config, args as any))(),
  );

  server.registerTool(
    "update_draft",
    {
      description: "Change fields of an existing draft. Refuses posts that are not drafts. Only the fields you pass are changed.",
      inputSchema: updateDraftShape,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => run("update_draft", () => updateDraft(client, config, args as any))(),
  );

  server.registerTool(
    "list_page_drafts",
    { description: "List the 20 most recently updated draft pages (static Ghost pages, not posts).", inputSchema: {}, annotations: { readOnlyHint: true } },
    run("list_page_drafts", () => listDrafts(client, config, "pages")),
  );

  server.registerTool(
    "create_page_draft",
    {
      description:
        `Create a Ghost page (a static page such as About, not a blog post) as a draft from Markdown. The page is always a draft; the owner reviews and publishes it in Ghost. Tags must already exist. ${imageRule}`,
      inputSchema: createDraftShape,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => run("create_page_draft", () => createDraft(client, config, args as any, "pages"))(),
  );

  server.registerTool(
    "update_page_draft",
    {
      description: "Change fields of an existing draft page. Refuses pages that are not drafts. Only the fields you pass are changed.",
      inputSchema: updateDraftShape,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => run("update_page_draft", () => updateDraft(client, config, args as any, "pages"))(),
  );

  return server;
}

export { z };
