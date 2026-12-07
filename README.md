# UISqueezy CLI

Pull [UISqueezy](https://www.uisqueezy.com) design tokens into your repository as CSS, SCSS, Tailwind CSS v4, TypeScript, JavaScript, DTCG, Swift (iOS) or Kotlin (Android). It works locally and in CI.

```bash
npx uisqueezy init
npx uisqueezy pull
npx uisqueezy add kotlin     # add a format later
npx uisqueezy pull --check   # in CI
```

**Documentation:** [packages/cli/README.md](packages/cli/README.md)

| Package | |
|---|---|
| [`@uisqueezy/cli`](packages/cli) | The CLI (`uisqueezy` command). |
| [`uisqueezy`](packages/uisqueezy) | Short name, so that `npx uisqueezy` works. Same CLI. |
| [`@uisqueezy/config`](packages/config) | Schema, types and validation of `uisqueezy.config.json`, shared by the CLI and other UISqueezy integrations. See its [versioning policy](packages/config/README.md#versioning-policy). |

## Development

```bash
corepack enable          # or: npm i -g pnpm@9
pnpm install
pnpm build               # config → cli (single-file bundle: packages/cli/dist/cli.js)
pnpm test                # unit + end-to-end tests against a local mock API
pnpm lint
node packages/cli/dist/cli.js --help
```

The end-to-end tests run the built `dist/cli.js` in a child process against a mock of the UISqueezy API, on Linux and Windows with Node 20 and 22.

Every PR that changes a published package needs a changeset (`pnpm changeset`). Releases are described in [docs/release.md](docs/release.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © UISqueezy Inc.
