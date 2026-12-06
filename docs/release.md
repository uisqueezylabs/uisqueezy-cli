# Releasing

Packages: `@uisqueezy/config`, `@uisqueezy/cli` and `uisqueezy`, the unscoped short name. `cli` and `uisqueezy` always share a version.
Releases are published from GitHub Actions with **npm trusted publishing (OIDC)**:

- No npm token is stored anywhere.
- Provenance is attached automatically, which requires this repository to be public.

## One-time setup

### 1. npm organization and name reservation

The `uisqueezy` npm organization exists. Whoever publishes must be an **Owner** or **Admin** of it and have **2FA** enabled.

A trusted publisher is configured from a package's own settings, so each package must exist first. Reserve the names with a placeholder `0.0.0`, published once from a local machine:

```bash
npm login
npm org ls uisqueezy              # your user should be owner/admin
mkdir reserve && cd reserve
for name in @uisqueezy/cli @uisqueezy/config uisqueezy; do
  dir=$(echo "$name" | tr '/@' '__'); mkdir "$dir" && cd "$dir"
  cat > package.json <<EOF
{
  "name": "$name",
  "version": "0.0.0",
  "description": "UISqueezy — reserved. The first release is coming soon.",
  "license": "MIT",
  "repository": { "type": "git", "url": "git+https://github.com/uisqueezylabs/uisqueezy-cli.git" }
}
EOF
  printf '# %s\n\nReserved for UISqueezy. See https://github.com/uisqueezylabs/uisqueezy-cli\n' "$name" > README.md
  npm publish --access public
  cd ..
done
```

Then, for each package, open **Settings → Publishing access → "Require two-factor authentication and disallow tokens"**. Trusted publishing is not affected.

### 2. GitHub

- **Environment `npm`:**
  - Add the release approvers as required reviewers.
  - Restrict deployment tags to `v*`.
- **Branch protection on `main`:** require pull requests and the `ci` checks.
- **Settings → Actions → General:** turn on "Allow GitHub Actions to create and approve pull requests". `version.yml` needs it. If the option is greyed out, enable it in the organization settings first.

### 3. Trusted publishers

Do this on the day of the first real release: npm expects the first publish within 2 days of saving the configuration.

For each package, open **Settings → Trusted Publisher → GitHub Actions** and fill in:

| Field | Value |
|---|---|
| Organization or user | `uisqueezylabs` |
| Repository | `uisqueezy-cli` |
| Workflow filename | `release.yml` |
| Environment name | `npm` |
| Allowed actions | **`npm publish`** ticked |

Entries created after 2026-09-03 allow only `npm stage publish` by default. `release.yml` runs a direct `npm publish`, which is then refused with `403 … OIDC permission denied for this action`.

## Every release

1. **Add a changeset to each PR** with `pnpm changeset`: pick the packages and the bump, then write one line for the changelog.
2. **Merge the version PR.** On `main`, `version.yml` opens or updates the **"chore: version packages"** PR, which bumps versions and changelogs. Merge it when you want to release.
3. **Tag the CLI version:**
   ```bash
   git pull
   git tag "v$(node -p "require('./packages/cli/package.json').version")"
   git push --tags
   ```
4. **Approve the release.** `release.yml` waits for the `npm` environment approval. It then builds and tests, and `scripts/publish.mjs` publishes every package version that is not on npm yet, in the order config → cli → uisqueezy. It uses `pnpm pack`, so `workspace:*` becomes a real version, and then `npm publish` (npm 11.5.1+, OIDC).
5. **Verify.** The package page shows the provenance badge, and `npm view @uisqueezy/cli dist.attestations` is not empty.

The first release needs no changeset. The versions in `package.json` (config `1.0.0`, cli and uisqueezy `0.1.0`) are released by pushing `v0.1.0`.

## `@uisqueezy/config` versioning

Breaking schema changes ship only in a new major. Consumers pin the major. The backend supports two majors during a transition. See [packages/config/README.md](../packages/config/README.md#versioning-policy).
