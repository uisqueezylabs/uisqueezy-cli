# UISqueezy CLI

Pull your [UISqueezy](https://www.uisqueezy.com) design tokens into your repository as CSS, SCSS, Tailwind CSS v4, TypeScript, JavaScript, DTCG JSON, Swift (iOS) or Kotlin (Android). It works locally and in CI.

```bash
npx uisqueezy init          # once: creates uisqueezy.config.json
npx uisqueezy pull          # download the files
npx uisqueezy add kotlin    # later: add another format
```

- Requires **Node.js 20+** on Linux, macOS or Windows.
- Ships as a single file with no runtime dependencies. In a terminal, `init` and `add` let you pick formats with the arrow keys; in CI the output stays plain.
- Unchanged files are not downloaded again: the CLI keeps an ETag cache and the server answers `304`.
- Files are written atomically, so dev servers never see a half-written file.

## Install

```bash
npm install --save-dev @uisqueezy/cli   # pinned in your project (recommended), runs as `npx uisqueezy`
npx uisqueezy@latest pull               # or without installing
```

## Access token

The CLI needs a project **access token** (`uisq_pat_…`) with the `export:read` scope:

1. In UISqueezy, open **project settings → Access tokens** and create a token with the `export:read` scope.
2. Put it in the environment, never in the config file:

```bash
export UISQUEEZY_TOKEN=uisq_pat_…          # macOS / Linux
$env:UISQUEEZY_TOKEN = "uisq_pat_…"        # PowerShell
```

To import token files with `uisqueezy import`, the token also needs the `tokens:write` scope: tick **Can import into branches** when you create it under the project's **Integrations → CLI**. Such a token writes into a branch only; main changes when the branch is merged through a change request.

In CI, store it as a secret named `UISQUEEZY_TOKEN`. To use a different variable name, pass `--token-env NAME`.
A config file that contains a `token`, `apiKey` or similar field is rejected.

## Commands

| Command | |
|---|---|
| `uisqueezy init` | Asks for the token (hidden) if `UISQUEEZY_TOKEN` is not set and finds the project from it. Suggests formats from your project (`Package.swift` or an Xcode project → swift, a Gradle project → kotlin, `tailwindcss` → tailwind, `typescript` → ts), writes `uisqueezy.config.json` and adds `.uisqueezy/` to `.gitignore`. Without prompts: `--yes [--format tailwind,ts] [--path file]`. If a config already exists, it offers to add formats to it; `--force` replaces it. |
| `uisqueezy add [format…]` | Adds formats to the config, e.g. `uisqueezy add kotlin swift`. Without a format it lists the formats not in the config and asks. Paths follow the names your config already uses; `--path file` sets one (single format). `--pull` downloads right away. |
| `uisqueezy remove <format or path>` | Removes an output from the config. The file already written is kept. |
| `uisqueezy pull` | Downloads every output. Unchanged files are not rewritten. |
| `uisqueezy pull --version 1.2.0` | Downloads the tokens of that release instead of the current ones. An unknown version exits **2**. |
| `uisqueezy pull --branch <slug>` | Downloads the tokens of that branch instead of main (`--branch main`: main). An unknown branch exits **2**. `--version` and `--branch` replace `version` and `branch` from the config, also with `--check`. |
| `uisqueezy pull --check` | Writes nothing. Exits **1** if a file is missing or differs from UISqueezy. Use it in CI to keep committed files in sync. |
| `uisqueezy import <file or folder…> --branch <slug>` | Imports DTCG (`.tokens.json`, a `.resolver.json` with its files) or Tokens Studio files into a branch and prints what was created, updated, unchanged and skipped. See [Import](#import). |
| `uisqueezy status` | Shows the API, the token (prefix, name, scopes), the project, the source from the config (main, a release or a branch), and per file whether it is up to date, edited locally, missing or never pulled. |

### Global options

| Option | |
|---|---|
| `-c, --config <path>` | Config file. Default: the nearest `uisqueezy.config.json` from the current directory upwards. |
| `--api-url <url>` | API base URL. Precedence: this flag, then config `apiUrl`, then `UISQUEEZY_API_URL`, then `https://api.uisqueezy.com`. |
| `--token-env <name>` | Environment variable holding the token. Default `UISQUEEZY_TOKEN`. |
| `-q, --quiet` | Print errors only. |
| `--json` | Print machine-readable JSON on stdout, errors included. |

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | `pull --check` found files that are out of date |
| 2 | Config or usage error, e.g. invalid config, unknown mode, unknown option |
| 3 | Token problem: missing, invalid or revoked token, missing `export:read` (or, for `import`, `tokens:write`) scope, or a token that belongs to another project |
| 4 | Network or server problem: unreachable, timeout, 5xx, rate limit. Network errors and 5xx are retried twice first. |

## Import

```bash
uisqueezy import tokens/brand.tokens.json --branch dark-mode --dry-run   # preview, writes nothing
uisqueezy import tokens/brand.tokens.json --branch dark-mode             # write into the branch
uisqueezy import tokens/ --branch dark-mode                              # a Tokens Studio folder
```

- A folder sends every `.json` file in it (also `$themes.json` and `$metadata.json`) with its path relative to the folder, as Tokens Studio sets need. Hidden folders and `node_modules` are skipped.
- `--branch` is required for a real import, and `main` is refused: create a branch on the project's **Branches** page, import, then merge it with a change request.
- `--dry-run` writes nothing and charges no credits. Without `--branch` it compares the files with main.
- An import adds and updates tokens and never deletes one. It uses import credits of the person who created the token.
- The project is `projectId` from `uisqueezy.config.json`, or the token's project when there is no config.
- A real import is sent once and not retried, so a network error never writes twice; a dry run is retried like a download.
- `--json` prints the server's report (`source`, `collections`, `variables`, `styles`, `skipped`, `warnings`, `changeSetId`) with `projectId` and `branch`.

Errors: a token without `tokens:write` or with a creator who can no longer edit the tokens exits **3**; a missing `--branch`, an unknown, merged or archived branch, or an invalid file exits **2**.

## Config: `uisqueezy.config.json`

```json
{
  "$schema": "https://unpkg.com/@uisqueezy/config@1/schema.json",
  "projectId": "47b1dffa-0341-4ad4-9721-03e21852d264",
  "outputs": [
    { "format": "tailwind", "path": "src/styles/acme.tailwind.css", "options": { "resetDefaults": true } },
    { "format": "ts", "path": "src/tokens/acme.tokens.ts", "modes": ["theme/dark"] },
    { "format": "js", "path": "dist/acme.tokens.js", "options": { "types": true } },
    { "format": "css", "path": "src/styles/acme.css" }
  ]
}
```

| Field | |
|---|---|
| `projectId` | The project the token belongs to. |
| `apiUrl` | Optional. Default `https://api.uisqueezy.com`. |
| `version` | Optional. Always pull this release, e.g. `"1.2.0"`: pinned tokens that change only when you change the version. Not together with `branch`. |
| `branch` | Optional. Pull this branch (its slug) instead of main. Not together with `version`. |
| `outputs[].format` | `css`, `scss`, `tailwind` (v4), `ts`, `js`, `dtcg`, `resolver`, `swift` (SwiftUI + UIKit), `kotlin` (Jetpack Compose) |
| `outputs[].path` | Relative to the config file. Always use `/`, on Windows too. |
| `outputs[].modes` | Only these modes, e.g. `["theme/dark"]`. The default mode is always included. Without it you get all modes. An unknown mode fails with the list of available modes. Supported by `css`, `scss`, `tailwind`, `ts`, `js`, `swift` and `kotlin`. |
| `outputs[].options.resetDefaults` | `tailwind`: drops Tailwind's default theme in the namespaces your project defines. |
| `outputs[].options.types` | `js`: also writes the `.d.ts` next to the file. |
| `outputs[].options.packageName` | `kotlin`: package of the generated file, e.g. `com.acme.tokens`. Default `design.tokens`. |

The schema lives in [`@uisqueezy/config`](https://www.npmjs.com/package/@uisqueezy/config). Editors validate and autocomplete the file through `$schema`.

The `.uisqueezy/` directory contains only the download cache (ETags). Do not commit it.
Generated files carry a "Generated by UISqueezy — do not edit" header (JSON formats excepted). Edit tokens in UISqueezy, then run `pull`.

### Line endings

The server sends LF. A file that Git checked out with CRLF (`core.autocrlf` on Windows) counts as unchanged, so `pull --check` does not fail on Windows runners because of line endings.

## CI

Two common setups:

- **Commit the generated files** and verify them with `pull --check`. Recommended: reviewers see token changes in diffs.
- **Do not commit them** and run `pull` before the build.

### GitHub Action

The repository is also a GitHub Action. Add the token as a repository secret, then:

```yaml
# .github/workflows/tokens.yml
name: tokens
on: [pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: uisqueezylabs/uisqueezy-cli@v0.4.0
        with:
          token: ${{ secrets.UISQUEEZY_TOKEN }}
```

It runs `uisqueezy pull --check` and fails the job, with the command to run in the summary, when a file is missing
or differs. It needs Node.js 20+ on the runner (GitHub-hosted runners have it).

| Input | |
|---|---|
| `token` | Required. Access token with `export:read`, from a secret. |
| `command` | `check` (default) or `pull`, which writes the files. |
| `version` / `branch` | A release or a branch instead of main, as `pull --version` / `--branch`. |
| `config` | Path of `uisqueezy.config.json`. Default: the nearest one. |
| `working-directory` | Directory to run in. Default `.`. |
| `api-url` | API base URL. |
| `cli-version` | npm version of the CLI. Default: the version of the action's tag (`v0.4.0` → `0.4.0`), otherwise `latest`. |

The `status` output is `up-to-date`, `out-of-date`, `pulled` or `failed`.

### GitHub Actions without the Action

```yaml
# .github/workflows/tokens.yml
name: tokens
on: [pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npx uisqueezy pull --check
        env:
          UISQUEEZY_TOKEN: ${{ secrets.UISQUEEZY_TOKEN }}
```

To pull before the build instead:

```yaml
      - run: npx uisqueezy pull
        env:
          UISQUEEZY_TOKEN: ${{ secrets.UISQUEEZY_TOKEN }}
      - run: npm run build
```

Scheduled sync that opens a PR when tokens change:

```yaml
on:
  schedule: [{ cron: '0 6 * * 1-5' }]
  workflow_dispatch:
permissions:
  contents: write
  pull-requests: write
jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npx uisqueezy@latest pull
        env:
          UISQUEEZY_TOKEN: ${{ secrets.UISQUEEZY_TOKEN }}
      - uses: peter-evans/create-pull-request@v7
        with:
          branch: uisqueezy/tokens
          title: 'chore: update design tokens'
          commit-message: 'chore: update design tokens'
```

### GitLab CI

Add `UISQUEEZY_TOKEN` under **Settings → CI/CD → Variables**, marked *Masked* and *Protected*.

The ready-made template adds a `uisqueezy:check` job that runs `pull --check` in merge requests and on the default
branch:

```yaml
# .gitlab-ci.yml
include:
  - remote: https://raw.githubusercontent.com/uisqueezylabs/uisqueezy-cli/v0.4.0/templates/uisqueezy.gitlab-ci.yml
```

Change it with job variables: `UISQUEEZY_COMMAND` (`check` or `pull`), `UISQUEEZY_VERSION` or `UISQUEEZY_BRANCH`,
`UISQUEEZY_CONFIG` and `UISQUEEZY_CLI_VERSION`, e.g.
`uisqueezy:check: { variables: { UISQUEEZY_VERSION: "1.2.0" } }`. To write the jobs yourself:

```yaml
# .gitlab-ci.yml
tokens:check:
  image: node:22
  stage: test
  script:
    - npm ci
    - npx uisqueezy pull --check
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
```

To pull before the build instead:

```yaml
build:
  image: node:22
  script:
    - npm ci
    - npx uisqueezy pull
    - npm run build
```

### Rate limits

Every file in `outputs` is one request, and a `js` output with `types` is two. Unchanged files cost a `304` but still count toward the per-token rate limit. If you hit the limit, the CLI exits **4** and prints when to retry. A short `Retry-After` of 10 seconds or less is waited out automatically, once.

## License

MIT © UISqueezy Inc.
