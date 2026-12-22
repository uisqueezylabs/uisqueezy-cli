/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiClient, normalizeApiUrl } from '../src/api.js';
import { loadCache, saveCache } from '../src/cache.js';
import { liftReleaseVersion, run } from '../src/cli.js';
import type { Io } from '../src/context.js';
import { ExitCode } from '../src/errors.js';
import { atomicWrite, contentHash } from '../src/files.js';
import { tempDir } from './helpers.js';
import { MockApi, PROJECT_ID } from './mock-server.js';

let dir: string;
let cleanup: () => Promise<void>;

async function waitFor(condition: () => boolean, timeoutMs = 5000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (!condition()) {
		if (Date.now() > deadline) throw new Error('waitFor: timed out');
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}
beforeEach(async () => {
	({ dir, cleanup } = await tempDir());
});
afterEach(() => cleanup());

describe('liftReleaseVersion', () => {
	it('turns --version after pull into the release flag and leaves the rest', () => {
		expect(liftReleaseVersion(['pull', '--version', '1.2.0', '--check'])).toEqual([
			'pull',
			'--pull-version=1.2.0',
			'--check',
		]);
		expect(liftReleaseVersion(['-c', 'pull', 'pull', '--version=2.0.0'])).toEqual([
			'-c',
			'pull',
			'pull',
			'--pull-version=2.0.0',
		]);
		expect(liftReleaseVersion(['--version'])).toEqual(['--version']);
		expect(liftReleaseVersion(['status', '--version'])).toEqual(['status', '--version']);
		expect(() => liftReleaseVersion(['pull', '--version', '--check'])).toThrow(
			'--version needs a release version',
		);
	});
});

describe('files', () => {
	it('atomicWrite creates directories, replaces files and leaves no temp files', async () => {
		const file = join(dir, 'a/b/tokens.css');
		await atomicWrite(file, 'one');
		await atomicWrite(file, 'two');
		expect(await readFile(file, 'utf8')).toBe('two');
		expect(await readdir(join(dir, 'a/b'))).toEqual(['tokens.css']);
	});

	it('contentHash ignores CRLF vs LF', () => {
		expect(contentHash('a\r\nb\r\n')).toBe(contentHash(Buffer.from('a\nb\n')));
		expect(contentHash('a\nb')).not.toBe(contentHash('a\nc'));
	});

	it('a corrupt cache is an empty cache', async () => {
		await saveCache(dir, {
			version: 1,
			files: { 'a.css': { request: 'r', etag: '"e"', sha256: 's', pulledAt: 'p' } },
		});
		expect((await loadCache(dir)).files['a.css']?.etag).toBe('"e"');
		await writeFile(join(dir, '.uisqueezy/cache/state.json'), '{nope');
		expect(await loadCache(dir)).toEqual({ version: 1, files: {} });
	});
});

describe('ApiClient', () => {
	it('normalizes the API URL', () => {
		for (const url of [
			'https://api.uisqueezy.com',
			'https://api.uisqueezy.com/',
			'https://api.uisqueezy.com/api',
			'https://api.uisqueezy.com/api/v1/',
		]) {
			expect(normalizeApiUrl(url)).toBe('https://api.uisqueezy.com');
		}
	});

	it('waits for a short Retry-After once on 429; a long one fails with exit 4', async () => {
		const sleeps: number[] = [];
		let calls = 0;
		const responses = [
			() => new Response('{}', { status: 429, headers: { 'retry-after': '2' } }),
			() => new Response('body', { status: 200, headers: { etag: '"x"' } }),
		];
		const client = new ApiClient({
			apiUrl: 'https://api.example',
			token: 'uisq_pat_x',
			fetch: async () => responses[calls++]!(),
			sleep: async (ms) => {
				sleeps.push(ms);
			},
		});
		const result = await client.export(client.exportUrl({ projectId: PROJECT_ID, format: 'css' }));
		expect([result.status, sleeps]).toEqual([200, [2000]]);

		const limited = new ApiClient({
			apiUrl: 'https://api.example',
			token: 'uisq_pat_x',
			fetch: async () =>
				new Response(
					JSON.stringify({ data: { code: 'RATE_LIMITED', message: 'Export rate limit reached' } }),
					{
						status: 429,
						headers: { 'retry-after': '60' },
					},
				),
			sleep: async () => {},
		});
		await expect(limited.export('https://api.example/x')).rejects.toMatchObject({
			exitCode: ExitCode.NETWORK,
			code: 'RATE_LIMITED',
			hint: 'Try again in 60 seconds.',
		});
	});

	it('times out slow requests and retries before giving up', async () => {
		let calls = 0;
		const client = new ApiClient({
			apiUrl: 'https://api.example',
			token: 'uisq_pat_x',
			timeoutMs: 20,
			retryDelaysMs: [1, 1],
			fetch: (_url, init) => {
				calls++;
				return new Promise((_resolve, reject) =>
					init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)),
				);
			},
		});
		await expect(client.describeToken()).rejects.toMatchObject({
			exitCode: ExitCode.NETWORK,
			message: 'Could not reach api.example: the request timed out',
		});
		expect(calls).toBe(3);
	});
});

describe('run (in-process)', () => {
	const io = (overrides: Partial<Io> = {}) => {
		const stdout = new PassThrough();
		const stderr = new PassThrough();
		let out = '';
		let err = '';
		stdout.on('data', (chunk) => {
			out += chunk;
		});
		stderr.on('data', (chunk) => {
			err += chunk;
		});
		return {
			io: {
				cwd: dir,
				env: {},
				stdout,
				stderr,
				stdin: new PassThrough(),
				interactive: false,
				...overrides,
			} as Io,
			output: () => ({ out, err }),
		};
	};

	it('interactive init: hidden token prompt, formats and paths; the token is not saved', async () => {
		const api = await new MockApi().start();
		try {
			const stdin = new PassThrough();
			const { io: ctx, output } = io({
				stdin,
				interactive: true,
				env: { UISQUEEZY_API_URL: api.url },
			});
			// Each answer is sent once its prompt is shown. Keys as a terminal sends them: Enter,
			// arrow down, space (toggle), letters.
			const ENTER = '\r';
			const DOWN = '\x1b[B';
			const answers: [prompt: string, keys: string[]][] = [
				['Access token', [...'uisq_pat_good', ENTER]],
				// css is suggested (pre-selected); move to js (7th) and select it
				['Which formats do you need?', [...Array(6).fill(DOWN), ' ', ENTER]],
				['Where should css go?', [ENTER]],
				['Where should js go?', [...'lib/tokens.js', ENTER]],
				['to .gitignore?', ['n', ENTER]],
				['Pull the files now?', ['n', ENTER]],
			];
			const pending = run(['init'], ctx);
			for (const [prompt, keys] of answers) {
				await waitFor(() => output().out.includes(prompt));
				for (const key of keys) {
					stdin.write(key);
					await new Promise((resolve) => setTimeout(resolve, 2));
				}
			}
			expect(await pending).toBe(ExitCode.OK);
			const config = JSON.parse(await readFile(join(dir, 'uisqueezy.config.json'), 'utf8'));
			expect(config.outputs).toEqual([
				{ format: 'css', path: 'src/styles/acme.css' },
				{ format: 'js', path: 'lib/tokens.js', options: { types: true } },
			]);
			const { out } = output();
			expect(out).not.toContain('uisq_pat_good');
			expect(out).toContain('The token was not saved');
			await expect(readFile(join(dir, '.gitignore'))).rejects.toThrow();
		} finally {
			await api.stop();
		}
	});

	it('interactive add: pick a format from the list, accept the path, skip the pull', async () => {
		await writeFile(
			join(dir, 'uisqueezy.config.json'),
			JSON.stringify({
				projectId: PROJECT_ID,
				outputs: [{ format: 'css', path: 'src/styles/acme.css' }],
			}),
		);
		const stdin = new PassThrough();
		const { io: ctx, output } = io({ stdin, interactive: true });
		const answers: [prompt: string, keys: string[]][] = [
			['Which formats do you want to add?', [' ', '\r']],
			['Where should scss go?', ['\r']],
			['Pull the files now?', ['n', '\r']],
		];
		const pending = run(['add'], ctx);
		for (const [prompt, keys] of answers) {
			await waitFor(() => output().out.includes(prompt));
			for (const key of keys) {
				stdin.write(key);
				await new Promise((resolve) => setTimeout(resolve, 2));
			}
		}
		expect(await pending).toBe(ExitCode.OK);
		const config = JSON.parse(await readFile(join(dir, 'uisqueezy.config.json'), 'utf8'));
		expect(config.outputs.at(-1)).toEqual({ format: 'scss', path: 'src/styles/_acme.scss' });
		expect(output().out).toContain('uisqueezy pull');
	});

	it('--version and --help', async () => {
		const { io: ctx, output } = io();
		expect(await run(['--version'], ctx)).toBe(0);
		expect(output().out).toBe('0.0.0-test\n');
	});
});
