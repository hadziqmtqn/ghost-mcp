# ghost-mcp

Remote MCP server that lets Claude Web create and revise **draft** posts and pages in the Ghost blog.
It wraps the Ghost Admin API. There is no tool to publish, schedule or delete.
Design: child page "Rancangan server MCP Ghost" under the MKT-008 card in Notion.

## Tools

| Tool | What it does |
|---|---|
| `list_tags` | Lists existing tags; `create_draft` accepts only these |
| `list_drafts` | Lists the 20 most recently updated drafts |
| `create_draft` | Markdown to HTML, always `status: draft` |
| `update_draft` | Changes a draft; refuses any post that is not a draft; never sends `status` |
| `list_page_drafts` | Lists the 20 most recently updated draft pages |
| `create_page_draft` | Same as `create_draft`, for a page (`/pages/`), always `status: draft` |
| `update_page_draft` | Same as `update_draft`, for a page; refuses any page that is not a draft |

Pages use the same fields and checks as posts (tags must exist, `feature_image` under `MEDIA_BASE_URL` when it is set). Their edit links open `/ghost/#/editor/page/<id>`.

## Environment

| Variable | Notes |
|---|---|
| `MCP_BEARER_TOKEN` | Required, at least 32 characters. Claude Web sends it as `Authorization: Bearer` |
| `GHOST_ADMIN_KEY` | Required, `<24-char id>:<64 hex secret>`, the Admin API key shown by a Ghost Custom Integration. Never commit it |
| `GHOST_URL` | Required. Internal URL of Ghost (for Dokploy, the Ghost service name and port 2368) |
| `GHOST_FORWARD_PROTO` | Set to `https` when Ghost's `url` is https, so internal HTTP calls are not redirected |
| `GHOST_PUBLIC_URL` | Required. Public URL of the blog, used for edit links, e.g. `https://blog.example.com` |
| `MEDIA_BASE_URL` | Optional. When set, `feature_image` must start with it (a trailing `/` is added). When unset, any `https:` image URL is accepted and the server logs a warning at startup |
| `RATE_LIMIT_PER_MINUTE` | Default 30, global |
| `PORT` | Default 3000. Endpoints: `POST /mcp`, `GET /healthz` |

## Run and test

The server checks every variable at startup and exits with an error if a required one is missing or malformed.

Needs Node 24 (runs the TypeScript files directly).

```sh
npm install
npm test        # unit tests plus MCP-over-HTTP tests against a fake Ghost (also run by CI on every PR)
npm run test:integration   # needs GHOST_URL and GHOST_ADMIN_KEY of a THROWAWAY Ghost
npm start       # needs the environment above
```

## Limits

- A post or page could be published between the draft check and the update in `update_draft` or `update_page_draft`. The window is a few milliseconds and the call only edits fields.
- Stateless: a new MCP server and transport per request.
- Image upload is not in v1.
- Verified against Ghost 6.82.0 (SQLite, local container): create, update, tag mapping and the refusal to edit a published post; for pages also create, list, update and the refusal to edit a published page (2026-12-18). The Dokploy internal network and `X-Forwarded-Proto` are still to be tested in MKT-008.2.

## Docker

```sh
docker build -t ghost-mcp .
docker run -p 127.0.0.1:3000:3000 \
  -e MCP_BEARER_TOKEN=... -e GHOST_URL=... -e GHOST_ADMIN_KEY=... \
  -e GHOST_PUBLIC_URL=https://blog.example.com ghost-mcp
```

Image: `node:24-bookworm-slim`, production dependencies only, runs as user `node`, healthcheck on `/healthz`. No secret is baked in; pass every variable at runtime (in Dokploy: Environment tab).
