/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
/** Process exit codes; stable, scripts and CI depend on them. */
export const ExitCode = {
	OK: 0,
	/** `pull --check` found files that differ from UISqueezy. */
	DIFFERENCES: 1,
	/** Config file or command-line usage error. */
	CONFIG: 2,
	/** Missing, invalid or revoked token, missing scope, token for another project. */
	AUTH: 3,
	/** Network error, timeout, server error, rate limit. */
	NETWORK: 4,
} as const;

export type ExitCodeValue = (typeof ExitCode)[keyof typeof ExitCode];

export class CliError extends Error {
	constructor(
		message: string,
		readonly exitCode: ExitCodeValue,
		/** What to do about it; printed under the message. */
		readonly hint?: string,
		/** Machine-readable reason (server error code or a CLI code). */
		readonly code?: string,
	) {
		super(message);
		this.name = 'CliError';
	}
}

export const configError = (message: string, hint?: string, code = 'CONFIG') =>
	new CliError(message, ExitCode.CONFIG, hint, code);
