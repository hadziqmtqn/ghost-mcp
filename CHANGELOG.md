# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org); before 1.0, a minor version may contain breaking changes.

## Unreleased

Nothing yet.

## 0.2.0 — 2026-12-21

First public release.

### Added

- MIT license, public README, security policy and contributing guide.
- Container images for `linux/amd64` and `linux/arm64` published to `ghcr.io/hadziqmtqn/ghost-mcp` for every release tag.

### Breaking

- `GHOST_PUBLIC_URL` is required; it no longer has a default.
- `MEDIA_BASE_URL` no longer has a default. When it is unset, `feature_image` accepts any `https:` URL and the server logs a warning at startup.

### Changed

- All environment variables are checked at startup; a missing or malformed value stops the server.
- `MEDIA_BASE_URL` always ends in `/`, so a prefix cannot match a look-alike host.
- Tool descriptions name the configured media base.
- CI runs the tests and builds the Docker image on every pull request.

## 0.1.0 — 2026-12-18

- Draft-only tools for posts (`list_tags`, `list_drafts`, `create_draft`, `update_draft`) and pages (`list_page_drafts`, `create_page_draft`, `update_page_draft`).
