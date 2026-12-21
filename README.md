# ghost-mcp

A remote [MCP](https://modelcontextprotocol.io) server that lets an AI assistant such as Claude write **draft** posts and pages in a [Ghost](https://ghost.org) blog through the Ghost Admin API.

It is draft-only by design. There is no tool to publish, schedule, unpublish or delete, and the server refuses to edit anything that is not a draft. A person still reviews and publishes every post in Ghost Admin.

## Tools

| Tool | What it does |
|---|---|
| `list_tags` | Lists existing tags; `create_draft` accepts only these |
| `list_drafts` | Lists the 20 most recently updated draft posts |
| `create_draft` | Turns Markdown into HTML and creates a post, always with `status: draft` |
| `update_draft` | Changes fields of a draft post; refuses a post that is not a draft and never sends `status` |
| `list_page_drafts` | Lists the 20 most recently updated draft pages |
| `create_page_draft` | Same as `create_draft`, for a page |
| `update_page_draft` | Same as `update_draft`, for a page |

Every result carries an `edit_url` that opens the post or page in Ghost Admin.

## How it keeps the blog safe

- **No publish path.** `status: draft` is set by the server, not taken from the input, and updates never send `status`.
- **Drafts only.** An update first reads the post; if it is published, scheduled or sent, the call is refused.
- **No raw HTML.** Markdown is rendered with raw HTML escaped, so a draft cannot carry scripts or iframes.
- **Known tags only.** Unknown tag names are refused, so the assistant cannot create tags.
- **Images.** With `MEDIA_BASE_URL` set, `feature_image` must be an already uploaded image under that URL. Without it, any `https:` URL is accepted and the server logs a warning at startup.
- **Access.** Every `/mcp` request needs `Authorization: Bearer <MCP_BEARER_TOKEN>`; a global rate limit applies. The server is stateless and keeps nothing between requests.

One race remains: a post could be published by a person in the few milliseconds between the draft check and the update. The update then only changes fields; it cannot change the status.

## Quick start

### 1. Create a Ghost Admin API key

In Ghost Admin, open **Settings → Integrations → Add custom integration**, give it a name (for example "Claude drafts") and copy the **Admin API key**. It looks like `<24-char id>:<64 hex secret>`. Treat it as a password: it can do anything the Admin API allows, and this server is what limits it to drafts.

### 2. Run the server

From a release image:

```sh
docker run -d --name ghost-mcp -p 127.0.0.1:3000:3000 \
  -e MCP_BEARER_TOKEN="$(openssl rand -hex 32)" \
  -e GHOST_URL=http://ghost:2368 \
  -e GHOST_ADMIN_KEY=<id>:<secret> \
  -e GHOST_PUBLIC_URL=https://blog.example.com \
  -e MEDIA_BASE_URL=https://blog.example.com/content/images/ \
  ghcr.io/hadziqmtqn/ghost-mcp:0.2.0
```

Or from source (Node 24 runs the TypeScript files directly):

```sh
npm ci --omit=dev
MCP_BEARER_TOKEN=... GHOST_URL=... GHOST_ADMIN_KEY=... GHOST_PUBLIC_URL=... npm start
```

Put the server behind HTTPS (a reverse proxy such as Caddy, Traefik or nginx). The bearer token travels in every request.

### 3. Connect your MCP client

Use the Streamable HTTP endpoint `https://<your-host>/mcp` and send the header `Authorization: Bearer <MCP_BEARER_TOKEN>`. In Claude, add it as a custom connector with that URL and bearer token. After upgrading the server, refresh the connector so the client loads the current tool list.

## Configuration

The server reads every variable once at startup and exits with an error if a required one is missing or malformed.

| Variable | Required | Notes |
|---|---|---|
| `MCP_BEARER_TOKEN` | yes | At least 32 characters. Generate it, for example with `openssl rand -hex 32` |
| `GHOST_ADMIN_KEY` | yes | Admin API key of a Ghost custom integration, `<id>:<hex secret>`. Never commit it |
| `GHOST_URL` | yes | URL the server uses to reach Ghost. On a private network this can be the internal address, e.g. `http://ghost:2368` |
| `GHOST_PUBLIC_URL` | yes | Public URL of the blog, used for edit links, e.g. `https://blog.example.com` |
| `MEDIA_BASE_URL` | no | When set, `feature_image` must start with it (a trailing `/` is added). When unset, any `https:` image URL is accepted |
| `GHOST_FORWARD_PROTO` | no | Set to `https` when Ghost's configured `url` is https but `GHOST_URL` is plain http, so Ghost does not redirect the internal calls |
| `RATE_LIMIT_PER_MINUTE` | no | Default 30, global across all clients |
| `PORT` | no | Default 3000. Endpoints: `POST /mcp`, `GET /healthz` (no token) |

The server sends `Accept-Version: v6.0` to the Admin API. It has been verified against Ghost 6.82.

## Development

```sh
npm install
npm test                   # unit tests plus MCP-over-HTTP tests against a fake Ghost
npm run test:integration   # needs GHOST_URL and GHOST_ADMIN_KEY of a THROWAWAY Ghost
```

The integration test creates posts and pages and deletes them again. Never point it at a real blog.

The Docker image is `node:24-bookworm-slim` with production dependencies only, runs as user `node` and has a healthcheck on `/healthz`. No secret is baked in.

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to propose changes and [CHANGELOG.md](CHANGELOG.md) for what changed between versions.

## Security

Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## License

[MIT](LICENSE)
