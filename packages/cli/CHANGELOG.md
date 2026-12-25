# @uisqueezy/cli

## 0.4.1

### Patch Changes

- b4579e8: Help, status and config error messages use plainer punctuation. Nothing changes in how the commands work.

## 0.4.0

### Minor Changes

- 697f760: `uisqueezy import <file or folder…> --branch <slug>` imports DTCG or Tokens Studio files into a branch with a token that has the `tokens:write` scope, and prints created, updated, unchanged and skipped tokens as a table. `--dry-run` writes nothing and may compare with main; a real import never goes to main and is not retried.
- 07e9adf: `uisqueezy pull --version 1.2.0` pulls the tokens of a release and `uisqueezy pull --branch <slug>` those of a branch, also with `--check`. The config takes the same choice as optional `version` or `branch` fields, and `uisqueezy status` shows it.

### Patch Changes

- 8cc0dca: The repository is now a GitHub Action (`uses: uisqueezylabs/uisqueezy-cli@v0.4.0`) that runs `pull --check` (or `pull`), and `templates/uisqueezy.gitlab-ci.yml` is a GitLab CI template to include. Both take a release or a branch and are described under CI in the README.

## 0.3.0

### Minor Changes

- 5178bad: Add `uisqueezy add [format…]` and `uisqueezy remove <format or path>` to change the outputs of an existing config, e.g. `uisqueezy add kotlin` after starting with CSS. `init` on an existing config now offers to add formats instead of failing.
- c214f08: New terminal experience for `init` and `add`: choose formats from a list with the arrow keys and space (each with a short description), a hidden token field, a spinner while the token is checked, and an offer to pull right away. `pull` in a terminal shows a spinner and coloured results. CI logs, pipes, `--yes`, `--json`, `--quiet` and `--check` keep the plain output. The package now ships the licenses of the bundled libraries in `dist/THIRD_PARTY_LICENSES.txt`.

## 0.2.0

### Minor Changes

- dbdbc34: Add the `swift` (iOS: SwiftUI + UIKit) and `kotlin` (Android: Jetpack Compose) formats. Kotlin outputs take an optional `options.packageName`. `init` suggests them for Swift package, Xcode and Gradle projects.

## 0.1.1

### Patch Changes

- 52596a8: Add license headers and set copyright holder to UISqueezy Inc.
