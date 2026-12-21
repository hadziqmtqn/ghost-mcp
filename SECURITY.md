# Security policy

ghost-mcp holds a Ghost Admin API key, so a flaw here can reach a live blog. Please report security problems privately.

## Reporting a vulnerability

Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. Do not open a public issue or pull request for a vulnerability.

Include what you found, how to reproduce it, and the version or commit you tested. You will get a reply within 7 days.

Examples of what counts:

- any way to publish, schedule, unpublish or delete a post or page through this server;
- any way to edit a post or page that is not a draft;
- getting raw HTML or scripts into a draft;
- bypassing the bearer token, the rate limit or the `MEDIA_BASE_URL` check;
- leaking the Admin API key or the bearer token.

## Supported versions

Only the latest release receives fixes.

## Operator checklist

- Serve the endpoint over HTTPS only.
- Use a long random `MCP_BEARER_TOKEN` and rotate it if it may have leaked.
- Use a dedicated Ghost custom integration for this server, so its key can be revoked on its own.
- Set `MEDIA_BASE_URL` to the place where your images are uploaded.
