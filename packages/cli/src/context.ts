/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { DEFAULT_API_URL } from '@uisqueezy/config';
import { CliError, ExitCode } from './errors.js';

/** Everything a command touches outside its arguments; tests pass their own. */
export interface Io {
	cwd: string;
	env: Record<string, string | undefined>;
	stdout: NodeJS.WritableStream;
	stderr: NodeJS.WritableStream;
	stdin: NodeJS.ReadableStream;
	/** stdin and stdout are a terminal: prompts are allowed. */
	interactive: boolean;
	fetch?: typeof fetch;
	sleep?: (ms: number) => Promise<void>;
}

export interface GlobalOptions {
	config?: string;
	apiUrl?: string;
	quiet: boolean;
	json: boolean;
	tokenEnv: string;
}

export const DEFAULT_TOKEN_ENV = 'UISQUEEZY_TOKEN';

/** Output for people (`info`), for scripts (`--json`) and errors. `--quiet` keeps only errors. */
export class Reporter {
	constructor(
		private readonly io: Io,
		private readonly options: Pick<GlobalOptions, 'quiet' | 'json'>,
	) {}

	get json(): boolean {
		return this.options.json;
	}

	info(line = ''): void {
		if (!this.options.quiet && !this.options.json) this.io.stdout.write(`${line}\n`);
	}

	/** Printed even with --quiet (but not with --json): why the command failed. */
	problem(line: string): void {
		if (!this.options.json) this.io.stderr.write(`${line}\n`);
	}

	result(value: unknown): void {
		if (this.options.json) this.io.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
	}
}

/** Precedence: --api-url > config apiUrl > UISQUEEZY_API_URL > default. */
export function resolveApiUrl(options: GlobalOptions, io: Io, configApiUrl?: string): string {
	return options.apiUrl ?? configApiUrl ?? io.env.UISQUEEZY_API_URL ?? DEFAULT_API_URL;
}

export function tokenFromEnv(options: GlobalOptions, io: Io): string | undefined {
	const value = io.env[options.tokenEnv]?.trim();
	return value ? value : undefined;
}

export function requireToken(options: GlobalOptions, io: Io): string {
	const token = tokenFromEnv(options, io);
	if (!token) {
		throw new CliError(
			`No access token: ${options.tokenEnv} is not set.`,
			ExitCode.AUTH,
			`Create a token under project settings → Access tokens (scope export:read) and set it, e.g. export ${options.tokenEnv}=uisq_pat_… (in CI: a secret).`,
			'NO_TOKEN',
		);
	}
	checkTokenShape(token, options.tokenEnv);
	return token;
}

export function checkTokenShape(token: string, source: string): void {
	if (!/^uisq_[a-z]+_\S+$/.test(token)) {
		throw new CliError(
			`${source} does not look like a UISqueezy access token (uisq_pat_…).`,
			ExitCode.AUTH,
			'Project API keys and login tokens do not work with the CLI; create an access token under project settings → Access tokens.',
			'INVALID_TOKEN_FORMAT',
		);
	}
}
