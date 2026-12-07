/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
// Publishes every package whose version is not on npm yet, in dependency order.
// `pnpm pack` turns `workspace:*` into real versions; `npm publish` (11.5.1+) does trusted
// publishing (OIDC) and attaches provenance. Run only from .github/workflows/release.yml.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PACKAGES = ['packages/config', 'packages/cli', 'packages/uisqueezy'];
const dryRun = process.argv.includes('--dry-run');
// `pnpm` on PATH (CI); locally e.g. PNPM="npx -y pnpm@9.15.9".
const PNPM = (process.env.PNPM ?? 'pnpm').split(' ');
const shell = process.platform === 'win32';
const run = (cmd, args, options = {}) =>
	execFileSync(cmd, args, {
		encoding: 'utf8',
		shell,
		stdio: ['ignore', 'pipe', 'inherit'],
		...options,
	});

for (const dir of PACKAGES) {
	const { name, version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
	let published = '';
	try {
		published = run('npm', ['view', `${name}@${version}`, 'version'], {
			stdio: ['ignore', 'pipe', 'ignore'],
		}).trim();
	} catch {
		// E404: not published yet
	}
	if (published === version) {
		console.log(`skip    ${name}@${version} (already on npm)`);
		continue;
	}
	const out = mkdtempSync(join(tmpdir(), 'uisqueezy-pack-'));
	run(PNPM[0], [...PNPM.slice(1), 'pack', '--pack-destination', out], { cwd: dir });
	const tarball = join(
		out,
		readdirSync(out).find((file) => file.endsWith('.tgz')),
	);
	console.log(`publish ${name}@${version}${dryRun ? ' (dry run)' : ''}`);
	execFileSync(
		'npm',
		['publish', tarball, '--access', 'public', ...(dryRun ? ['--dry-run'] : [])],
		{
			stdio: 'inherit',
			shell,
		},
	);
}
