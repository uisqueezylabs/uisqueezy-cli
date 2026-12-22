# @uisqueezy/config

Schema, TypeScript type and validation for `uisqueezy.config.json`, the configuration file of the [UISqueezy CLI](../cli).
It is the single source of truth for the format. The CLI and other UISqueezy integrations all use this package.

```jsonc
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
| `projectId` | Project UUID. The access token must belong to this project. |
| `apiUrl` | Optional. Default `https://api.uisqueezy.com`. |
| `version` | Optional. Pull this release, e.g. `"1.2.0"`, instead of the current tokens. Not together with `branch`. |
| `branch` | Optional. Pull this branch (its slug) instead of main; `"main"` is the same as leaving it out. Not together with `version`. |
| `outputs[].format` | `css`, `scss`, `dtcg`, `resolver`, `tailwind`, `ts`, `js`, `swift`, `kotlin` |
| `outputs[].path` | File to write, relative to the config file. |
| `outputs[].dir` | Reserved for multi-file formats (none yet). |
| `outputs[].modes` | `["axis/mode"]`: only these modes; the default mode is always included. Not for `dtcg`/`resolver`. |
| `outputs[].options.resetDefaults` | `tailwind` only. |
| `outputs[].options.types` | `js` only: also writes the `.d.ts` next to the file. |
| `outputs[].options.packageName` | `kotlin` only: package of the generated file, e.g. `com.acme.tokens`. |

The access token is **never** stored in this file. A field such as `token` or `apiKey` is rejected (`TOKEN_IN_CONFIG`).
Use the `UISQUEEZY_TOKEN` environment variable.

## API

```ts
import { validateConfig, type UisqueezyConfig, ConfigSchema, FORMATS } from '@uisqueezy/config';

const result = validateConfig(JSON.parse(text));
if (!result.ok) {
  for (const error of result.errors) console.error(`${error.path}: ${error.message}`);
}
```

- `ConfigSchema`: TypeBox schema. It is plain JSON Schema and is also published as `@uisqueezy/config/schema.json`.
- `validateConfig(input)`: returns `{ ok: true, config }` or `{ ok: false, errors: [{ path, message, code }] }`. It applies the schema plus per-format rules.
- `UisqueezyConfig` and `Output`: TypeScript types.
- `FORMATS`, `MODE_FORMATS`, `CONFIG_FILE_NAME`, `SCHEMA_URL`, `DEFAULT_API_URL`, `CONFIG_MAJOR`, `typesPathFor()`.

The package ships both CommonJS and ES modules and works on Node 18+.

## Versioning policy

The config file outlives CLI versions: it is committed to user repositories and read by several systems. The rules:

1. **A breaking schema change only ships in a new major version.**
   Breaking means a config valid today fails or behaves differently. Examples: removing or renaming a field, making a field required, narrowing allowed values, changing a default.
   Adding an optional field, a new `format` or a new option is a **minor** release.
2. **Consumers pin the major.** Depend on `"@uisqueezy/config": "^1"`, so that a new major is never picked up implicitly.
3. **Two majors side by side during a transition.** When major `N+1` ships, UISqueezy accepts both `N` and `N+1` until the transition ends. A consumer that must read both can install them under aliases, e.g. `"@uisqueezy/config-v1": "npm:@uisqueezy/config@^1"`, and pick the validator from the file's `$schema` (`…/@uisqueezy/config@N/schema.json`). A file without `$schema` is treated as the oldest supported major.
4. **The end of a transition is announced** in the changelog and the CLI prints a warning for the old major before support is removed.
5. The `$schema` URL contains the major (`@1`), so editors validate against the major the file was written for.
