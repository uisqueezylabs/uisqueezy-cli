# Contributing

Thanks for helping improve the UISqueezy CLI. This guide covers how to set up the repo and what we expect in a
pull request.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- For a bug, open an issue with the bug report template first, unless the fix is small and obvious.
- For a new feature, a new option or a change to the config format, open a feature request and wait for a
  maintainer to agree on the approach. This saves you work on a change we cannot merge.
- Security issues go through [SECURITY.md](SECURITY.md), never through a public issue.

## Repository layout

| Package | |
|---|---|
| [`packages/cli`](packages/cli) | `@uisqueezy/cli`, the `uisqueezy` command. Bundled into a single file, `dist/cli.js`. |
| [`packages/uisqueezy`](packages/uisqueezy) | `uisqueezy`, the short name so that `npx uisqueezy` works. Always released with the same version as the CLI. |
| [`packages/config`](packages/config) | `@uisqueezy/config`, the schema, types and validation of `uisqueezy.config.json`. |

## Setup

You need Node.js 20+ and pnpm 9.

```bash
corepack enable          # or: npm i -g pnpm@9
pnpm install
pnpm build
node packages/cli/dist/cli.js --help
```

The tests run the built CLI against a local mock of the UISqueezy API, so you do not need an account or an access
token to contribute. To try the CLI against a real project, set `UISQUEEZY_TOKEN` in your environment; never put a
token in a file in this repo.

## Checks

Run these before you open a pull request. CI runs the same ones on Linux and Windows with Node 20 and 22.

```bash
pnpm build
pnpm typecheck
pnpm lint                # pnpm format fixes formatting
pnpm test
```

Add or update tests for any change in behaviour. CLI behaviour is covered end to end in
`packages/cli/test/cli.e2e.test.ts`; extend the mock API in `packages/cli/test/mock-server.ts` when you need a new
response.

Keep the CLI free of runtime dependencies: it ships as one file that must run without `node_modules`.

## Changesets

Every pull request that changes a published package needs a changeset:

```bash
pnpm changeset
```

Pick the packages, `patch`, `minor` or `major`, and write one line for the changelog. Docs, test and tooling
changes do not need one.

The exit codes, the `--json` output and the config format are public interfaces. Changing them is a breaking
change. A breaking change to `@uisqueezy/config` ships only in a new major; see its
[versioning policy](packages/config/README.md#versioning-policy).

## Pull requests

- Branch from `main` and keep each pull request focused on one change.
- Use a short, imperative title, for example `fix: keep CRLF files unchanged in pull --check`.
- Fill in the pull request template.
- A maintainer reviews every pull request before it is merged. Releases are done by maintainers; see
  [docs/release.md](docs/release.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE) of this project.
