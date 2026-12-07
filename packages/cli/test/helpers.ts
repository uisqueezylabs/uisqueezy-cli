/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'cli.js');

export interface CliRun {
	code: number;
	stdout: string;
	stderr: string;
}

/** Runs the built single-file CLI (`dist/cli.js`) in a child process, as users do. */
export function runCli(
	args: string[],
	options: { cwd: string; env?: Record<string, string | undefined> },
): Promise<CliRun> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries({ ...process.env, ...options.env })) {
		if (value !== undefined && !key.startsWith('UISQUEEZY_')) env[key] = value;
	}
	for (const [key, value] of Object.entries(options.env ?? {})) {
		if (value !== undefined) env[key] = value;
	}
	return new Promise((resolve) => {
		execFile(
			process.execPath,
			[CLI, ...args],
			{ cwd: options.cwd, env },
			(error, stdout, stderr) => {
				const code = error ? (typeof error.code === 'number' ? error.code : 99) : 0;
				resolve({ code, stdout, stderr });
			},
		);
	});
}

export async function tempDir(): Promise<{ dir: string; cleanup: () => Promise<void> }> {
	const dir = await mkdtemp(join(tmpdir(), 'uisqueezy-cli-'));
	return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

export const read = (file: string) => readFile(file, 'utf8');
export const write = (file: string, text: string) => writeFile(file, text);
