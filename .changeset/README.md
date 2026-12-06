# Changesets

Add a changeset to every PR that changes a published package:

```bash
pnpm changeset
```

Pick the packages, the bump (patch / minor / major) and write one line for the changelog.
`@uisqueezy/cli` and `uisqueezy` are released together with the same version.
A **major** bump of `@uisqueezy/config` is a breaking schema change — see `packages/config/README.md`.
