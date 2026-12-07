# Security policy

## Reporting a vulnerability

Please do not report security issues through public GitHub issues, discussions or pull requests.

Report them privately in one of these ways:

- GitHub: use **Report a vulnerability** on the [Security tab](https://github.com/uisqueezylabs/uisqueezy-cli/security/advisories/new) of this repository.
- Email: admin@uisqueezy.com

Include what you found, the steps to reproduce it, the package and version (`npx uisqueezy --version`), your
Node.js version and OS, and the impact you expect. Never send real access tokens (`uisq_pat_…`), project data or
other people's data; redact them.

We aim to confirm your report within 3 business days and to keep you updated until it is resolved. Please give us
reasonable time to fix the issue before you disclose it publicly.

## Scope

This policy covers the code in this repository and the npm packages built from it: `@uisqueezy/cli`, `uisqueezy`
and `@uisqueezy/config`. Issues in the UISqueezy web app or API can be reported through the same channels; we will
route them to the right team.

## If an access token leaked

If you committed or published a UISqueezy access token by mistake, revoke it right away in UISqueezy under
**project settings → Access tokens** and create a new one. Removing it from Git history alone is not enough.

## Supported versions

Only the latest release of each package on npm receives security fixes. Releases are published from GitHub Actions
with npm provenance; you can check it with `npm audit signatures`.
