/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { read, runCli, tempDir, write } from './helpers.js';
import { MockApi, OTHER_PROJECT_ID, PROJECT_ID } from './mock-server.js';

let api: MockApi;
let dir: string;
let cleanup: () => Promise<void>;

beforeAll(async () => {
	api = await new MockApi().start();
});
afterAll(() => api.stop());
beforeEach(async () => {
	({ dir, cleanup } = await tempDir());
	api.requests.length = 0;
	api.failures = [];
	api.imports.length = 0;
	api.written.clear();
});
afterEach(() => cleanup());

/** `token: null` runs without UISQUEEZY_TOKEN. */
const cli = (
	args: string[],
	token: string | null = 'uisq_pat_good',
	env: Record<string, string> = {},
) =>
	runCli(args, {
		cwd: dir,
		env: { UISQUEEZY_API_URL: api.url, UISQUEEZY_TOKEN: token ?? undefined, ...env },
	});

const writeConfig = (config: object) =>
	write(join(dir, 'uisqueezy.config.json'), JSON.stringify(config, null, 2));

const baseConfig = {
	projectId: PROJECT_ID,
	outputs: [
		{ format: 'css', path: 'src/styles/acme.css' },
		{ format: 'js', path: 'src/tokens/acme.tokens.js', options: { types: true } },
	],
};

describe('init → pull → 304 → change → --check → pull → --check', () => {
	it('runs the whole flow with the exit codes CI depends on', async () => {
		await write(
			join(dir, 'package.json'),
			JSON.stringify({ devDependencies: { tailwindcss: '4', typescript: '5' } }),
		);

		const init = await cli(['init', '--yes']);
		expect(init.stderr).toBe('');
		expect(init.code).toBe(0);
		const config = JSON.parse(await read(join(dir, 'uisqueezy.config.json')));
		expect(config).toEqual({
			$schema: 'https://unpkg.com/@uisqueezy/config@1/schema.json',
			projectId: PROJECT_ID,
			apiUrl: api.url,
			outputs: [
				{ format: 'tailwind', path: 'src/styles/acme.tailwind.css' },
				{ format: 'ts', path: 'src/tokens/acme.tokens.ts' },
			],
		});
		expect(await read(join(dir, '.gitignore'))).toBe('.uisqueezy/\n');
		expect(JSON.stringify(config)).not.toContain('uisq_pat');

		const first = await cli(['pull']);
		expect([first.code, first.stdout]).toEqual([
			0,
			expect.stringContaining('created  src/styles/acme.tailwind.css'),
		]);
		expect(await read(join(dir, 'src/tokens/acme.tokens.ts'))).toBe(
			api.files.ts!.replace('{modes}', 'all'),
		);
		expect(
			api
				.exportRequests()
				.every((r) =>
					/^uisqueezy-cli\/\d+\.\d+\.\d+ \(node /.test(String(r.headers['user-agent'])),
				),
		).toBe(true);

		api.requests.length = 0;
		const again = await cli(['pull']);
		expect(again.code).toBe(0);
		expect(again.stdout).toContain('All 2 file(s) are up to date.');
		expect(api.exportRequests().map((r) => r.status)).toEqual([304, 304]);
		expect(api.exportRequests().every((r) => r.headers['if-none-match'])).toBe(true);

		api.files.tailwind = '@theme inline {\n\t--color-blue: var(--acme-blue-2);\n}\n';
		const check = await cli(['pull', '--check']);
		expect(check.code).toBe(1);
		expect(check.stderr).toContain('differs    src/styles/acme.tailwind.css');
		expect(check.stderr).toContain('1 of 2 file(s) out of date');
		expect(await read(join(dir, 'src/styles/acme.tailwind.css'))).not.toContain('acme-blue-2');

		const update = await cli(['pull']);
		expect(update.stdout).toMatch(/updated\s+src\/styles\/acme\.tailwind\.css/);
		expect(update.stdout).toMatch(/unchanged\s+src\/tokens\/acme\.tokens\.ts/);
		expect(await read(join(dir, 'src/styles/acme.tailwind.css'))).toContain('acme-blue-2');

		const clean = await cli(['pull', '--check']);
		expect([clean.code, clean.stderr]).toEqual([0, '']);
	});
});

describe('pull', () => {
	it('--check without a cache (fresh CI checkout) compares content; CRLF checkouts count as equal', async () => {
		await writeConfig({
			projectId: PROJECT_ID,
			outputs: [
				{ format: 'css', path: 'acme.css' },
				{ format: 'scss', path: '_acme.scss' },
			],
		});
		await write(join(dir, 'acme.css'), api.files.css!.replace(/\n/g, '\r\n'));
		const check = await cli(['pull', '--check', '--json']);
		expect(check.code).toBe(1);
		expect(JSON.parse(check.stdout)).toEqual({
			command: 'pull --check',
			ok: false,
			files: [
				{ format: 'css', path: 'acme.css', status: 'unchanged', notModified: false },
				{ format: 'scss', path: '_acme.scss', status: 'missing', notModified: false },
			],
		});
		expect(api.exportRequests().every((r) => !r.headers['if-none-match'])).toBe(true);
		await expect(readFile(join(dir, '_acme.scss'))).rejects.toThrow();
		await expect(readFile(join(dir, '.uisqueezy/cache/state.json'))).rejects.toThrow();
	});

	it('sends modes and options; js with types writes the .d.ts too', async () => {
		await writeConfig({
			projectId: PROJECT_ID,
			outputs: [
				{ format: 'ts', path: 't.ts', modes: ['theme/dark', 'density/compact'] },
				{ format: 'tailwind', path: 'tw.css', options: { resetDefaults: true } },
				{ format: 'js', path: 'lib/t.js', options: { types: true } },
			],
		});
		const result = await cli(['pull']);
		expect(result.code).toBe(0);
		expect(api.exportRequests().map((r) => decodeURIComponent(r.url.split('?')[1]!))).toEqual([
			'format=ts&modes=theme/dark,density/compact',
			'format=tailwind&resetDefaults=true',
			'format=js',
			'format=dts',
		]);
		expect(await read(join(dir, 'lib/t.d.ts'))).toBe(api.files.dts);
		expect(await read(join(dir, 'tw.css'))).toContain('/* reset */');
	});

	it('a locally edited file is downloaded again (no stale ETag) and overwritten', async () => {
		await writeConfig(baseConfig);
		await cli(['pull']);
		await write(join(dir, 'src/styles/acme.css'), 'edited by hand');
		api.requests.length = 0;
		const result = await cli(['pull']);
		expect(result.stdout).toMatch(/updated\s+src\/styles\/acme\.css/);
		expect(api.exportRequests()[0]!.headers['if-none-match']).toBeUndefined();
		expect(api.exportRequests()[1]!.status).toBe(304);
		expect(await read(join(dir, 'src/styles/acme.css'))).toBe(api.files.css);
	});

	it('finds the config in a parent directory and writes relative to it', async () => {
		await writeConfig(baseConfig);
		const { mkdir } = await import('node:fs/promises');
		await mkdir(join(dir, 'packages/app'), { recursive: true });
		const result = await runCli(['pull', '-q'], {
			cwd: join(dir, 'packages/app'),
			env: { UISQUEEZY_API_URL: api.url, UISQUEEZY_TOKEN: 'uisq_pat_good' },
		});
		expect([result.code, result.stdout, result.stderr]).toEqual([0, '', '']);
		expect(await read(join(dir, 'src/styles/acme.css'))).toBe(api.files.css);
	});

	it('retries 5xx and network errors, then exits 4', async () => {
		await writeConfig(baseConfig);
		api.failures = [{ status: 503 }, { status: 502 }];
		const recovered = await cli(['pull', '-q']);
		expect(recovered.code).toBe(0);

		api.failures = [{ status: 500 }, { status: 500 }, { status: 500 }];
		const failed = await cli(['pull']);
		expect(failed.code).toBe(4);
		expect(failed.stderr).toContain('UISqueezy server error (HTTP 500)');

		const unreachable = await cli(['pull', '--api-url', 'http://127.0.0.1:9']);
		expect(unreachable.code).toBe(4);
		expect(unreachable.stderr).toContain('Could not reach 127.0.0.1:9');
	});

	it('unknown mode → exit 2 with the server message', async () => {
		await writeConfig({
			projectId: PROJECT_ID,
			outputs: [{ format: 'ts', path: 't.ts', modes: ['theme/sepia'] }],
		});
		const result = await cli(['pull']);
		expect(result.code).toBe(2);
		expect(result.stderr).toContain('Available modes: theme/default, theme/dark');
	});
});

describe('pull a release or a branch', () => {
	const css = join('src', 'styles', 'acme.css');
	const config = {
		projectId: PROJECT_ID,
		outputs: [{ format: 'css', path: 'src/styles/acme.css' }],
	};
	const query = () => api.exportRequests().map((r) => r.url.split('?')[1]);

	it('--version pulls that release, --check compares with it and names the command', async () => {
		await writeConfig(config);
		const release = await cli(['pull', '--version', '1.2.0']);
		expect([release.code, release.stdout]).toEqual([
			0,
			expect.stringContaining('From release 1.2.0'),
		]);
		expect(await read(join(dir, css))).toBe(`${api.files.css}/* release 1.2.0 */\n`);
		expect(query()).toEqual(['format=css&version=1.2.0']);

		const same = await cli(['pull', '--check', '--version=1.2.0']);
		expect(same.code).toBe(0);
		const current = await cli(['pull', '--check']);
		expect([current.code, current.stderr]).toEqual([
			1,
			expect.stringContaining('Run `uisqueezy pull` and commit'),
		]);
		await cli(['pull']);
		const behind = await cli(['pull', '--check', '--version', '1.2.0']);
		expect([behind.code, behind.stderr]).toEqual([
			1,
			expect.stringContaining('(release 1.2.0). Run `uisqueezy pull --version 1.2.0`'),
		]);
	});

	it('takes version or branch from the config; a flag replaces it; branch main is main', async () => {
		await writeConfig({ ...config, branch: 'dark-mode' });
		const branch = await cli(['pull', '--json']);
		expect(JSON.parse(branch.stdout).source).toEqual({ version: null, branch: 'dark-mode' });
		expect(await read(join(dir, css))).toBe(`${api.files.css}/* branch dark-mode */\n`);
		expect((await cli(['pull', '--version', '1.2.0'])).code).toBe(0);
		expect((await cli(['pull', '--branch', 'main'])).code).toBe(0);
		expect(query()).toEqual([
			'format=css&branch=dark-mode',
			'format=css&version=1.2.0',
			'format=css',
		]);

		const status = await cli(['status']);
		expect(status.stdout).toContain('Source   branch dark-mode');
		await writeConfig({ ...config, version: '1.2.0' });
		expect(JSON.parse((await cli(['status', '--json'])).stdout).source).toEqual({
			version: '1.2.0',
			branch: null,
		});
	});

	it('an unknown release or branch → exit 2 with a hint; usage errors → exit 2', async () => {
		await writeConfig(config);
		const release = await cli(['pull', '--version', '9.9.9', '--json']);
		expect(release.code).toBe(2);
		expect(JSON.parse(release.stdout).error).toMatchObject({
			code: 'RELEASE_NOT_FOUND',
			message: 'Release 9.9.9 not found in this project.',
		});
		const branch = await cli(['pull', '--branch', 'nope']);
		expect([branch.code, branch.stderr]).toEqual([
			2,
			expect.stringContaining('Branch not found: nope'),
		]);
		expect(branch.stderr).toContain('Branches page');

		expect((await cli(['pull', '--version'])).stderr).toContain(
			'--version needs a release version',
		);
		expect((await cli(['pull', '--version', '1.2.0', '--branch', 'dark-mode'])).code).toBe(2);
		expect((await cli(['status', '--branch', 'dark-mode'])).code).toBe(2);
		expect(api.exportRequests()).toHaveLength(2);
		const version = await cli(['--version']);
		expect([version.code, version.stdout]).toEqual([0, expect.stringMatching(/^\d+\.\d+\.\d+\n$/)]);
	});
});

describe('auth and config errors', () => {
	beforeEach(() => writeConfig(baseConfig));

	it.each([
		['missing token', null, 'UISQUEEZY_TOKEN is not set'],
		['malformed token', 'abc123', 'does not look like a UISqueezy access token'],
		['unknown token', 'uisq_pat_nope', 'The access token was rejected: Invalid access token.'],
		['revoked token', 'uisq_pat_revoked', 'revoked'],
		['token without export:read', 'uisq_pat_mcponly', 'export:read scope'],
		['token of another project', 'uisq_pat_other', 'Check projectId in uisqueezy.config.json'],
	])('%s → exit 3', async (_name, token, message) => {
		const result = await cli(['pull'], token);
		expect(result.code).toBe(3);
		expect(result.stderr).toContain(message);
	});

	it('--json prints a structured error on stdout', async () => {
		const result = await cli(['pull', '--json'], 'uisq_pat_mcponly');
		expect(result.code).toBe(3);
		expect(JSON.parse(result.stdout).error).toMatchObject({
			code: 'INSUFFICIENT_SCOPE',
			exitCode: 3,
		});
	});

	it('--token-env reads another variable', async () => {
		const result = await cli(['pull', '-q', '--token-env', 'DS_TOKEN'], null, {
			DS_TOKEN: 'uisq_pat_good',
		});
		expect(result.code).toBe(0);
	});

	it('a token in the config → exit 2, invalid config → exit 2 with the location', async () => {
		await writeConfig({ ...baseConfig, token: 'uisq_pat_good' });
		const token = await cli(['pull']);
		expect(token.code).toBe(2);
		expect(token.stderr).toContain('token: Do not put access tokens in the config file');
		expect(token.stderr).toContain('revoke the token');

		await writeConfig({ projectId: PROJECT_ID, outputs: [{ format: 'xml', path: 'x' }] });
		const invalid = await cli(['pull']);
		expect([invalid.code, invalid.stderr]).toEqual([
			2,
			expect.stringContaining('outputs[0].format: Unknown format "xml"'),
		]);

		await writeFile(join(dir, 'uisqueezy.config.json'), '{ "projectId": ');
		expect((await cli(['pull'])).code).toBe(2);
	});

	it('usage errors → exit 2', async () => {
		expect((await cli(['pull', '--yes'])).code).toBe(2);
		expect((await cli(['deploy'])).code).toBe(2);
		expect((await cli(['pull', '--nope'])).code).toBe(2);
		expect((await cli([])).code).toBe(2);
		expect((await cli(['--help'])).code).toBe(0);
	});
});

describe('status', () => {
	it('shows token, project and file states', async () => {
		await writeConfig(baseConfig);
		await cli(['pull']);
		await write(join(dir, 'src/styles/acme.css'), 'edited');
		const result = await cli(['status', '--json']);
		expect(result.code).toBe(0);
		const body = JSON.parse(result.stdout);
		expect(body.project).toEqual({ id: PROJECT_ID, name: 'Acme', slug: 'acme' });
		expect(body.token.scopes).toEqual(['export:read']);
		expect(body.files.map((f: { path: string; state: string }) => `${f.path}:${f.state}`)).toEqual([
			'src/styles/acme.css:modified',
			'src/tokens/acme.tokens.js:ok',
			'src/tokens/acme.tokens.d.ts:ok',
		]);
		const text = await cli(['status']);
		expect(text.stdout).toContain('Project  Acme (acme)');
	});

	it('a token that cannot pull the configured project → exit 3', async () => {
		await writeConfig(baseConfig);
		const other = await cli(['status'], 'uisq_pat_other');
		expect(other.code).toBe(3);
		expect(other.stderr).toContain(`belongs to project ${OTHER_PROJECT_ID}`);
		const scope = await cli(['status'], 'uisq_pat_mcponly');
		expect([scope.code, scope.stderr]).toEqual([
			3,
			expect.stringContaining('lacks the export:read scope'),
		]);
	});
});

describe('native formats', () => {
	it('pulls swift and kotlin files, with the kotlin package from the config', async () => {
		await writeConfig({
			projectId: PROJECT_ID,
			outputs: [
				{ format: 'swift', path: 'Sources/DesignTokens/AcmeTokens.swift', modes: ['theme/dark'] },
				{
					format: 'kotlin',
					path: 'app/src/main/java/com/acme/tokens/AcmeTokens.kt',
					options: { packageName: 'com.acme.tokens' },
				},
			],
		});
		const result = await cli(['pull']);
		expect(result.code).toBe(0);
		expect(await read(join(dir, 'Sources/DesignTokens/AcmeTokens.swift'))).toContain(
			'modes=theme/dark',
		);
		expect(await read(join(dir, 'app/src/main/java/com/acme/tokens/AcmeTokens.kt'))).toContain(
			'package com.acme.tokens',
		);
		const urls = api.exportRequests().map((r) => r.url);
		expect(
			urls.some((u) => u.includes('format=kotlin') && u.includes('packageName=com.acme.tokens')),
		).toBe(true);
		expect((await cli(['pull', '--check'])).code).toBe(0);
	});

	it('init suggests swift for an iOS project and kotlin for an Android project', async () => {
		await write(join(dir, 'Package.swift'), '// swift-tools-version:5.9');
		await write(join(dir, 'settings.gradle.kts'), 'rootProject.name = "app"');
		expect((await cli(['init', '--yes'])).code).toBe(0);
		expect(JSON.parse(await read(join(dir, 'uisqueezy.config.json'))).outputs).toEqual([
			{ format: 'swift', path: 'Sources/DesignTokens/AcmeTokens.swift' },
			{ format: 'kotlin', path: 'app/src/main/java/design/tokens/AcmeTokens.kt' },
		]);
	});
});

describe('init', () => {
	it('refuses to overwrite, needs --yes outside a terminal, validates --format', async () => {
		expect((await cli(['init'])).stderr).toContain('not a terminal');
		expect((await cli(['init', '--yes', '--format', 'xml'])).code).toBe(2);
		expect((await cli(['init', '--yes', '--format', 'css,ts', '--path', 'a.css'])).code).toBe(2);
		const ok = await cli(['init', '--yes', '--format', 'scss', '--path', 'styles/_tokens.scss']);
		expect(ok.code).toBe(0);
		expect(JSON.parse(await read(join(dir, 'uisqueezy.config.json'))).outputs).toEqual([
			{ format: 'scss', path: 'styles/_tokens.scss' },
		]);
		const again = await cli(['init', '--yes']);
		expect([again.code, again.stderr]).toEqual([2, expect.stringContaining('already exists')]);
		expect((await cli(['init', '--yes', '--force'])).code).toBe(0);
	});

	it('keeps an existing .gitignore and adds the cache directory once', async () => {
		await write(join(dir, '.gitignore'), 'node_modules');
		await cli(['init', '--yes', '--format', 'css']);
		await cli(['init', '--yes', '--force', '--format', 'css']);
		expect(await read(join(dir, '.gitignore'))).toBe('node_modules\n.uisqueezy/\n');
	});

	it('without a token outside a terminal → exit 3', async () => {
		const result = await cli(['init', '--yes'], null);
		expect(result.code).toBe(3);
	});
});

describe('add and remove', () => {
	const config = async () => JSON.parse(await read(join(dir, 'uisqueezy.config.json')));

	it('adds formats with paths named like the existing outputs, and pulls with --pull', async () => {
		await writeConfig(baseConfig);
		const result = await cli(['add', 'kotlin', 'swift']);
		expect([result.code, result.stderr]).toEqual([0, '']);
		expect((await config()).outputs.slice(2)).toEqual([
			{ format: 'kotlin', path: 'app/src/main/java/design/tokens/AcmeTokens.kt' },
			{ format: 'swift', path: 'Sources/DesignTokens/AcmeTokens.swift' },
		]);
		expect(api.exportRequests()).toHaveLength(0);

		expect((await cli(['add', 'tailwind', '--path', 'theme.css', '--pull'])).code).toBe(0);
		expect(await read(join(dir, 'theme.css'))).toContain('@theme');
		expect(await read(join(dir, 'src/styles/acme.css'))).toContain(':root');
	});

	it('keeps the rest of the config file as written', async () => {
		const text = `{\n\t"$schema": "https://example.com/schema.json",\n\t"projectId": "${PROJECT_ID}",\n\t"outputs": [{ "format": "css", "path": "a.css" }]\n}\n`;
		await write(join(dir, 'uisqueezy.config.json'), text);
		expect((await cli(['add', 'ts', '--path', 'a.ts'])).code).toBe(0);
		const after = await read(join(dir, 'uisqueezy.config.json'));
		expect(
			after.startsWith('{\n\t"$schema": "https://example.com/schema.json",\n\t"projectId"'),
		).toBe(true);
		expect(JSON.parse(after).outputs).toEqual([
			{ format: 'css', path: 'a.css' },
			{ format: 'ts', path: 'a.ts' },
		]);
	});

	it('refuses duplicates, unknown formats, and add without a format outside a terminal', async () => {
		await writeConfig(baseConfig);
		const duplicate = await cli(['add', 'css']);
		expect([duplicate.code, duplicate.stderr]).toEqual([
			2,
			expect.stringContaining('css is already in the config'),
		]);
		expect((await cli(['add', 'css', '--path', 'src/styles/acme.css'])).stderr).toContain(
			'already an output',
		);
		expect((await cli(['add', 'css', '--path', 'other.css'])).code).toBe(0);
		expect((await cli(['add', 'xml'])).code).toBe(2);
		expect((await cli(['add'])).stderr).toContain('No format given');
		expect((await cli(['add', 'css,ts', '--path', 'x.css'])).code).toBe(2);
	});

	it('removes by format or path and keeps the files', async () => {
		await writeConfig(baseConfig);
		await cli(['pull']);
		const result = await cli(['remove', 'css']);
		expect([result.code, result.stdout]).toEqual([0, expect.stringContaining('removed  css')]);
		expect((await config()).outputs).toEqual([baseConfig.outputs[1]]);
		expect(await read(join(dir, 'src/styles/acme.css'))).toContain(':root');

		expect((await cli(['remove', 'scss'])).stderr).toContain('No output matches');
		expect((await cli(['remove', 'src/tokens/acme.tokens.js'])).stderr).toContain(
			'at least one output',
		);
		expect((await cli(['remove'])).code).toBe(2);
	});

	it('init points to `add` when a config exists outside a terminal', async () => {
		await writeConfig(baseConfig);
		const result = await cli(['init', '--yes']);
		expect([result.code, result.stderr]).toEqual([2, expect.stringContaining('uisqueezy add')]);
	});
});

const STUDIO = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'tokens-studio');

describe('import', () => {
	const importCli = (args: string[], token: string | null = 'uisq_pat_import') =>
		cli(['import', ...args], token);

	beforeEach(async () => {
		await cp(STUDIO, join(dir, 'tokens'), { recursive: true });
		await writeConfig(baseConfig);
	});

	it('imports a Tokens Studio folder into a branch without losing a file or a token', async () => {
		const result = await importCli(['tokens', '--branch', 'dark-mode']);
		expect(result.stderr).toBe('');
		expect(result.code).toBe(0);
		expect(result.stdout).toContain('Imported into branch dark-mode.');
		expect(result.stdout).toContain('Source   tokens-studio, 5 files, 6 tokens');
		expect(result.stdout).toMatch(/Variables\s+6\s+0\s+0/);
		expect(result.stdout).not.toContain('Skipped');
		expect(result.stdout).toContain('merge it with a change request');

		const [sent] = api.imports;
		expect(sent).toMatchObject({ dryRun: false, branch: 'dark-mode' });
		expect(sent!.files.map((f) => f.name)).toEqual([
			'$metadata.json',
			'$themes.json',
			'core/base.json',
			'theme/brand-a.json',
			'theme/brand-b.json',
		]);
		for (const file of sent!.files) {
			expect(file.content).toBe(await read(join(dir, 'tokens', ...file.name.split('/'))));
		}

		const again = await importCli(['tokens', '--branch', 'dark-mode', '--json']);
		expect(again.code).toBe(0);
		expect(JSON.parse(again.stdout)).toMatchObject({
			projectId: PROJECT_ID,
			branch: 'dark-mode',
			dryRun: false,
			variables: { created: 0, updated: 0, unchanged: 6 },
		});
	});

	it('--dry-run writes nothing, may compare with main and shows skipped tokens as a table', async () => {
		await write(
			join(dir, 'brand.tokens.json'),
			JSON.stringify({
				color: { $type: 'color', brand: { $value: '#3366ff' } },
				motion: { $type: 'duration', fast: { $value: '120ms' } },
			}),
		);
		const preview = await importCli(['brand.tokens.json', '--dry-run']);
		expect(preview.code).toBe(0);
		expect(preview.stdout).toContain('Dry run against main: nothing was written.');
		expect(preview.stdout).toMatch(/would create\s+would update\s+unchanged/);
		expect(preview.stdout).toMatch(/Variables\s+1\s+0\s+0/);
		expect(preview.stdout).toContain('Skipped (not imported) (1)');
		expect(preview.stdout).toMatch(/UNSUPPORTED_TYPE\s+motion\.fast\s+Unsupported type "duration"/);
		expect(api.imports).toEqual([expect.objectContaining({ dryRun: true, branch: null })]);
		expect(api.written.size).toBe(0);

		const onBranch = await importCli(['brand.tokens.json', '--dry-run', '--branch', 'dark-mode']);
		expect(onBranch.stdout).toContain('Dry run against dark-mode');
		expect(api.written.size).toBe(0);
	});

	it('needs a branch for a real import, and refuses main', async () => {
		for (const args of [['tokens'], ['tokens', '--branch', 'main']]) {
			const result = await importCli(args);
			expect(result.code).toBe(2);
			expect(result.stderr).toContain('Imports go to a branch: pass --branch <slug>.');
		}
		expect(api.imports).toHaveLength(0);
	});

	it('maps token and branch errors to exit codes with a hint', async () => {
		const readOnly = await importCli(['tokens', '--branch', 'dark-mode'], 'uisq_pat_good');
		expect(readOnly.code).toBe(3);
		expect(readOnly.stderr).toContain('tokens:write');
		expect(readOnly.stderr).toContain('Can import into branches');

		const unknown = await importCli(['tokens', '--branch', 'nope']);
		expect(unknown.code).toBe(2);
		expect(unknown.stderr).toContain('Branch not found: nope');

		const other = await importCli(['tokens', '--branch', 'dark-mode'], 'uisq_pat_other');
		expect(other.code).toBe(3);
	});

	it('without a config imports into the token’s project; checks files before sending', async () => {
		await rm(join(dir, 'uisqueezy.config.json'));
		const result = await importCli(['tokens/core/base.json', '--branch', 'dark-mode', '--json']);
		expect(result.code).toBe(0);
		expect(JSON.parse(result.stdout)).toMatchObject({ projectId: PROJECT_ID });

		const missing = await importCli(['nope.json', '--dry-run']);
		expect([missing.code, missing.stderr]).toEqual([
			2,
			expect.stringContaining('File not found: nope.json'),
		]);

		await mkdir(join(dir, 'empty'));
		expect((await importCli(['empty', '--dry-run'])).code).toBe(2);
		expect((await importCli(['--dry-run'])).code).toBe(2);
		expect((await importCli(['tokens', '--check'])).code).toBe(2);
		expect(api.imports).toHaveLength(1);
	});
});
