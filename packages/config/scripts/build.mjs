/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
// Builds CJS + ESM bundles, type declarations and schema.json from src/index.ts.
import { execFileSync } from 'node:child_process';
import { copyFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });

const common = {
	entryPoints: [join(root, 'src/index.ts')],
	bundle: true,
	platform: 'node',
	target: 'node18',
	external: ['@sinclair/typebox'],
	logLevel: 'warning',
};
await build({ ...common, format: 'cjs', outfile: join(dist, 'index.cjs') });
await build({ ...common, format: 'esm', outfile: join(dist, 'index.mjs') });

const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
execFileSync(
	process.execPath,
	[tsc, '-p', join(root, 'tsconfig.json'), '--emitDeclarationOnly', '--outDir', dist],
	{ stdio: 'inherit' },
);
copyFileSync(join(dist, 'index.d.ts'), join(dist, 'index.d.mts'));

const { ConfigSchema } = createRequire(import.meta.url)(join(dist, 'index.cjs'));
writeFileSync(join(root, 'schema.json'), `${JSON.stringify(ConfigSchema, null, 2)}\n`);
