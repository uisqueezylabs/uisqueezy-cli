# uisqueezy

## 0.4.1

### Patch Changes

- Updated dependencies [b4579e8]
  - @uisqueezy/cli@0.4.1

## 0.4.0

### Patch Changes

- Updated dependencies [8cc0dca]
- Updated dependencies [697f760]
- Updated dependencies [07e9adf]
  - @uisqueezy/cli@0.4.0

## 0.3.0

### Minor Changes

- 5178bad: Add `uisqueezy add [format…]` and `uisqueezy remove <format or path>` to change the outputs of an existing config, e.g. `uisqueezy add kotlin` after starting with CSS. `init` on an existing config now offers to add formats instead of failing.
- c214f08: New terminal experience for `init` and `add`: choose formats from a list with the arrow keys and space (each with a short description), a hidden token field, a spinner while the token is checked, and an offer to pull right away. `pull` in a terminal shows a spinner and coloured results. CI logs, pipes, `--yes`, `--json`, `--quiet` and `--check` keep the plain output. The package now ships the licenses of the bundled libraries in `dist/THIRD_PARTY_LICENSES.txt`.

### Patch Changes

- Updated dependencies [5178bad]
- Updated dependencies [c214f08]
  - @uisqueezy/cli@0.3.0

## 0.2.0

### Minor Changes

- dbdbc34: Add the `swift` (iOS: SwiftUI + UIKit) and `kotlin` (Android: Jetpack Compose) formats. Kotlin outputs take an optional `options.packageName`. `init` suggests them for Swift package, Xcode and Gradle projects.

### Patch Changes

- Updated dependencies [dbdbc34]
  - @uisqueezy/cli@0.2.0

## 0.1.1

### Patch Changes

- 52596a8: Add license headers and set copyright holder to UISqueezy Inc.
- Updated dependencies [52596a8]
  - @uisqueezy/cli@0.1.1
