# @uisqueezy/config

## 1.2.1

### Patch Changes

- b4579e8: Help, status and config error messages use plainer punctuation. Nothing changes in how the commands work.

## 1.2.0

### Minor Changes

- 07e9adf: `uisqueezy pull --version 1.2.0` pulls the tokens of a release and `uisqueezy pull --branch <slug>` those of a branch, also with `--check`. The config takes the same choice as optional `version` or `branch` fields, and `uisqueezy status` shows it.

## 1.1.0

### Minor Changes

- dbdbc34: Add the `swift` (iOS: SwiftUI + UIKit) and `kotlin` (Android: Jetpack Compose) formats. Kotlin outputs take an optional `options.packageName`. `init` suggests them for Swift package, Xcode and Gradle projects.

## 1.0.1

### Patch Changes

- 52596a8: Add license headers and set copyright holder to UISqueezy Inc.
