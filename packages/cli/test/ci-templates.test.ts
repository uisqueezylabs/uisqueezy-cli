/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CLI, read, tempDir, write } from './helpers.js';
import { MockApi, PROJECT_ID } from './mock-server.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

let api: MockApi;
let dir: string;
let cleanup: () => Promise<void>;

beforeAll(async () => {
	api = await new MockApi().start();
});
afterAll(() => api.stop());
beforeEach(async () => {
	({ dir, cleanup } = await tempDir());
	await write(
		join(dir, 'uisqueezy.config.json'),
		JSON.stringify({ projectId: PROJECT_ID, outputs: [{ format: 'css', path: 'tokens.css' }] }),
	);
});
afterEach(() => cleanup());

interface ShellRun {
	code: number;
	stdout: string;
	stderr: string;
}

/** Runs a script with the npx call replaced by the built CLI (and the npm version it asked for). */
async function runScript(
	shell: string,
	script: string,
	npx: string,
	env: Record<string, string>,
): Promise<ShellRun> {
	expect(script).toContain(npx);
	const file = join(dir, 'script.sh');
	const version = /@uisqueezy\/cli@(.+)"$/.exec(npx)![1];
	await writeFile(
		file,
		script
			.replace(npx, `sh -c 'echo "cli@$0" && exec node "$TEST_CLI" "$@"' "${version}"`)
			.replace(/\r\n/g, '\n'),
	);
	const base: Record<string, string> = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (value !== undefined && !key.startsWith('UISQUEEZY_') && !key.startsWith('INPUT_'))
			base[key] = value;
	}
	return new Promise((resolve) => {
		execFile(
			shell,
			[file],
			{ cwd: dir, env: { ...base, TEST_CLI: CLI, UISQUEEZY_API_URL: api.url, ...env } },
			(error, stdout, stderr) =>
				resolve({ code: error ? Number(error.code ?? 99) : 0, stdout, stderr }),
		);
	});
}

describe('GitHub Action (action.yml, action/run.sh)', () => {
	const action = (env: Record<string, string>) =>
		readFile(join(ROOT, 'action', 'run.sh'), 'utf8').then((script) =>
			runScript('bash', script, 'npx --yes "@uisqueezy/cli@$version"', {
				GITHUB_OUTPUT: join(dir, 'output.txt'),
				GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
				INPUT_TOKEN: 'uisq_pat_good',
				...env,
			}),
		);
	const output = () => read(join(dir, 'output.txt'));

	it('pulls, passes check on matching files and fails it on a changed one', async () => {
		const pulled = await action({ INPUT_COMMAND: 'pull', ACTION_REF: 'v0.4.0' });
		expect([pulled.code, pulled.stdout]).toEqual([0, expect.stringContaining('cli@0.4.0')]);
		expect(await read(join(dir, 'tokens.css'))).toBe(api.files.css);
		expect(await output()).toBe('status=pulled\n');

		const ok = await action({ ACTION_REF: 'main' });
		expect([ok.code, ok.stdout]).toEqual([0, expect.stringContaining('cli@latest')]);
		expect(await output()).toContain('status=up-to-date\n');

		const behind = await action({ INPUT_VERSION: '1.2.0', INPUT_CLI_VERSION: '0.4.1' });
		expect(behind.code).toBe(1);
		expect(behind.stdout).toContain('cli@0.4.1');
		expect(behind.stdout).toContain('::error title=UISqueezy::Design token files are out of date.');
		expect(await output()).toContain('status=out-of-date\n');
		expect(await read(join(dir, 'summary.md'))).toContain(
			'Run `npx uisqueezy pull --version 1.2.0` and commit the result.',
		);
	});

	it('refuses an empty token or an unknown command; passes the CLI exit code on', async () => {
		const empty = await action({ INPUT_TOKEN: '' });
		expect([empty.code, empty.stdout]).toEqual([
			2,
			expect.stringContaining('token input is empty'),
		]);
		expect((await action({ INPUT_COMMAND: 'push' })).code).toBe(2);
		const revoked = await action({ INPUT_TOKEN: 'uisq_pat_revoked' });
		expect(revoked.code).toBe(3);
		expect(await output()).toContain('status=failed');
	});
});

describe('GitLab CI template (templates/uisqueezy.gitlab-ci.yml)', () => {
	/** The `.uisqueezy` job's script block, as GitLab runs it. */
	const gitlab = async (env: Record<string, string>) => {
		const yaml = (await readFile(join(ROOT, 'templates', 'uisqueezy.gitlab-ci.yml'), 'utf8'))
			.replace(/\r\n/g, '\n')
			.split('\n');
		const start = yaml.indexOf('    - |');
		const end = yaml.findIndex((line, i) => i > start && line !== '' && !line.startsWith('      '));
		const script = yaml
			.slice(start + 1, end)
			.map((line) => line.slice(6))
			.join('\n');
		// biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion
		const npx = 'npx --yes "@uisqueezy/cli@${UISQUEEZY_CLI_VERSION:-latest}"';
		return runScript('sh', script, npx, {
			UISQUEEZY_TOKEN: 'uisq_pat_good',
			UISQUEEZY_CLI_VERSION: 'latest',
			...env,
		});
	};

	it('fails a check on a missing or changed file, passes after pull', async () => {
		const missing = await gitlab({ UISQUEEZY_COMMAND: 'check' });
		expect([missing.code, missing.stderr]).toEqual([
			1,
			expect.stringContaining('Run `npx uisqueezy pull` and commit the result.'),
		]);
		expect((await gitlab({ UISQUEEZY_COMMAND: 'pull' })).code).toBe(0);
		expect((await gitlab({ UISQUEEZY_COMMAND: 'check' })).code).toBe(0);
		const branch = await gitlab({ UISQUEEZY_COMMAND: 'check', UISQUEEZY_BRANCH: 'dark-mode' });
		expect([branch.code, branch.stderr]).toEqual([
			1,
			expect.stringContaining('`npx uisqueezy pull --branch dark-mode`'),
		]);
		expect((await gitlab({ UISQUEEZY_TOKEN: '' })).code).toBe(2);
	});
});
