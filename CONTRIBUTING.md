# Contributing

Thanks for helping. Bug reports, fixes and small focused features are welcome.

## Ground rules

The server is **draft-only**. Changes that add a way to publish, schedule, unpublish or delete content, or to edit non-draft content, will not be accepted. New tools must keep that rule and should come with a test that proves it.

## Workflow

1. Open an issue first for anything larger than a small fix, so the approach can be agreed.
2. Fork, branch from `main`, and keep one change per pull request.
3. Run `npm test` (Node 24). CI runs the same tests and builds the Docker image on every pull request.
4. If you change behaviour, update `README.md` and add a line under "Unreleased" in `CHANGELOG.md`.

Run `npm run test:integration` only against a throwaway Ghost; it creates and deletes content.

## Code style

- TypeScript run directly by Node 24 (type stripping): no build step, no enums or other syntax that needs transpiling.
- Validate tool input with zod and return user-facing errors as tool errors, never stack traces.
- Keep dependencies few; ask in an issue before adding one.

## Releases

Maintainers release by bumping `version` in `package.json`, moving the "Unreleased" notes in `CHANGELOG.md` under the new version, merging, and pushing a tag `v<version>`. The release workflow then publishes `ghcr.io/hadziqmtqn/ghost-mcp:<version>`.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
