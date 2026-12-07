/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
// Single-file bundle: dist/cli.js (ESM, Node 20+, no runtime dependencies).
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
rmSync(join(root, 'dist'), { recursive: true, force: true });

const result = await build({
	metafile: true,
	entryPoints: [join(root, 'src/main.ts')],
	outfile: join(root, 'dist/cli.js'),
	bundle: true,
	platform: 'node',
	format: 'esm',
	target: 'node20',
	banner: { js: '#!/usr/bin/env node' },
	define: { __CLI_VERSION__: JSON.stringify(version) },
	legalComments: 'none',
	logLevel: 'warning',
});

// The licenses of the bundled third-party packages ship next to the bundle.
const packages = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
	const match = /^(.*node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+))\//.exec(
		input,
	);
	if (!match || packages.has(match[2])) continue;
	const dir = join(root, match[1]);
	const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
	const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
	packages.set(match[2], {
		version: pkg.version,
		license: pkg.license,
		text: file ? readFileSync(join(dir, file), 'utf8').trim() : null,
	});
}
const notices = [...packages]
	.sort(([a], [b]) => a.localeCompare(b))
	.map(
		([name, p]) => `${name}@${p.version} (${p.license})\n\n${p.text ?? `License: ${p.license}`}`,
	);
if (notices.length > 0 && existsSync(join(root, 'dist'))) {
	writeFileSync(
		join(root, 'dist/THIRD_PARTY_LICENSES.txt'),
		`Third-party software bundled in dist/cli.js\n\n${notices.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`,
	);
}
