/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { parseArgs } from 'node:util';
import { FORMATS } from '@uisqueezy/config';
import { add, remove } from './commands/add.js';
import { importTokens } from './commands/import.js';
import { init } from './commands/init.js';
import { pull } from './commands/pull.js';
import { status } from './commands/status.js';
import { DEFAULT_TOKEN_ENV, type GlobalOptions, type Io } from './context.js';
import { CliError, configError, ExitCode, type ExitCodeValue } from './errors.js';
import { VERSION } from './version.js';

const HELP = `uisqueezy ${VERSION} — pull UISqueezy design tokens into your repo

Usage
  uisqueezy init                 create uisqueezy.config.json (asks for format and paths)
  uisqueezy add [format…]        add formats to the config (asks which, if none given)
  uisqueezy remove <format|path> remove an output from the config (the file is kept)
  uisqueezy pull                 download every output in the config
  uisqueezy pull --check         exit 1 if a file differs from UISqueezy (writes nothing)
  uisqueezy pull --version 1.2.0 the tokens of a release instead of the current ones
  uisqueezy pull --branch <slug> the tokens of a branch instead of main
  uisqueezy status               token, project and the state of each file
  uisqueezy import <file|dir…> --branch <slug>
                                 import DTCG or Tokens Studio files into a branch
  uisqueezy import <file…> --dry-run
                                 show what an import would change (writes nothing)

Options
  -c, --config <path>    config file (default: nearest uisqueezy.config.json)
      --api-url <url>    API base URL (default: config apiUrl, UISQUEEZY_API_URL, https://api.uisqueezy.com)
      --token-env <name> environment variable holding the token (default: UISQUEEZY_TOKEN)
  -q, --quiet            print errors only
      --json             machine-readable output on stdout
  -h, --help             show this help
  -v, --version          show the version

init options
  -y, --yes              no prompts: suggested formats and default paths
      --format <list>    comma-separated formats (see Formats)
      --path <file>      output path (single format only)
      --force            replace an existing config

pull options
      --check            compare only; exit 1 if a file differs
      --version <ver>    a release (e.g. 1.2.0); replaces "version"/"branch" in the config
      --branch <slug>    a branch (main for main); replaces "version"/"branch" in the config

import options
      --branch <slug>    the branch to write to (required; main changes through a change request)
      --dry-run          report created, updated and skipped tokens without writing

add options
  -y, --yes              no prompts: default paths
      --path <file>      output path (single format only)
      --pull             pull the files right after adding

Formats
  ${FORMATS.join(', ')}

Environment
  UISQUEEZY_TOKEN        access token (uisq_pat_…, scope export:read; tokens:write to import); never put it in the config

Exit codes
  0 ok · 1 --check found differences · 2 config or usage error · 3 token/permission · 4 network/server
`;

const OPTIONS = {
	config: { type: 'string', short: 'c' },
	'api-url': { type: 'string' },
	'token-env': { type: 'string' },
	quiet: { type: 'boolean', short: 'q' },
	json: { type: 'boolean' },
	help: { type: 'boolean', short: 'h' },
	version: { type: 'boolean', short: 'v' },
	check: { type: 'boolean' },
	yes: { type: 'boolean', short: 'y' },
	format: { type: 'string' },
	path: { type: 'string' },
	force: { type: 'boolean' },
	pull: { type: 'boolean' },
	'dry-run': { type: 'boolean' },
	branch: { type: 'string' },
	/** `pull --version <release>`, renamed by {@link liftReleaseVersion}. */
	'pull-version': { type: 'string' },
} as const;

/** Options that take a value, so the word after them is not the command. */
const WITH_VALUE = new Set([
	'-c',
	'--config',
	'--api-url',
	'--token-env',
	'--format',
	'--path',
	'--branch',
]);

const COMMAND_FLAGS: Record<string, string[]> = {
	init: ['yes', 'format', 'path', 'force'],
	add: ['yes', 'path', 'pull'],
	remove: [],
	pull: ['check', 'pull-version', 'branch'],
	status: [],
	import: ['dry-run', 'branch'],
};

/** Commands that take positional arguments (formats or paths). */
const WITH_ARGUMENTS = new Set(['add', 'remove', 'import']);

/** Runs one CLI invocation and returns the exit code; never throws. */
export async function run(argv: string[], io: Io): Promise<ExitCodeValue> {
	let json = argv.includes('--json');
	try {
		const { values, positionals } = parseUsage(liftReleaseVersion(argv));
		json = Boolean(values.json);
		if (values.version) {
			io.stdout.write(`${VERSION}\n`);
			return ExitCode.OK;
		}
		const [command, ...rest] = positionals;
		if (values.help || !command) {
			io.stdout.write(HELP);
			return command || values.help ? ExitCode.OK : ExitCode.CONFIG;
		}
		if (!(command in COMMAND_FLAGS)) {
			throw configError(`Unknown command "${command}".`, 'Run `uisqueezy --help`.', 'USAGE');
		}
		if (rest.length > 0 && !WITH_ARGUMENTS.has(command))
			throw configError(`Unexpected argument "${rest[0]}".`, undefined, 'USAGE');
		const allowed = new Set(COMMAND_FLAGS[command]);
		const misplaced = Object.keys(COMMAND_FLAGS)
			.flatMap((c) => COMMAND_FLAGS[c]!)
			.filter((flag) => !allowed.has(flag) && values[flag as keyof typeof values] !== undefined);
		if (misplaced.length > 0) {
			throw configError(
				`--${misplaced[0]} is not an option of \`${command}\`.`,
				undefined,
				'USAGE',
			);
		}

		const options: GlobalOptions = {
			config: values.config,
			apiUrl: values['api-url'],
			quiet: Boolean(values.quiet),
			json,
			tokenEnv: values['token-env'] ?? DEFAULT_TOKEN_ENV,
		};
		if (options.apiUrl !== undefined && !/^https?:\/\/\S+$/.test(options.apiUrl)) {
			throw configError(
				`--api-url must be an http(s) URL, got "${options.apiUrl}".`,
				undefined,
				'USAGE',
			);
		}

		switch (command) {
			case 'init':
				return await init(options, io, {
					yes: Boolean(values.yes),
					force: Boolean(values.force),
					format: values.format,
					path: values.path,
				});
			case 'add':
				return await add(options, io, {
					yes: Boolean(values.yes),
					formats: rest,
					path: values.path,
					pull: Boolean(values.pull),
				});
			case 'remove':
				return await remove(options, io, { targets: rest });
			case 'pull': {
				const version = flagValue('--version', values['pull-version']);
				const branch = flagValue('--branch', values.branch);
				if (version && branch) {
					throw configError('Use --version or --branch, not both.', undefined, 'USAGE');
				}
				return await pull(options, io, {
					check: Boolean(values.check),
					source: { ...(version ? { version } : {}), ...(branch ? { branch } : {}) },
				});
			}
			case 'import':
				return await importTokens(options, io, {
					paths: rest,
					dryRun: Boolean(values['dry-run']),
					branch: flagValue('--branch', values.branch),
				});
			default:
				return await status(options, io);
		}
	} catch (error) {
		return reportError(error, io, json);
	}
}

/**
 * `--version` prints the CLI version, except after `pull`, where `--version <release>` picks a
 * release: that one becomes `--pull-version`.
 */
export function liftReleaseVersion(argv: string[]): string[] {
	const out: string[] = [];
	let command: string | undefined;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]!;
		if (command === 'pull' && (arg === '--version' || arg.startsWith('--version='))) {
			const value = arg === '--version' ? argv[i + 1] : arg.slice('--version='.length);
			if (arg === '--version') i++;
			if (!value || value.startsWith('-')) {
				throw configError(
					'--version needs a release version, e.g. `uisqueezy pull --version 1.2.0`.',
					'`uisqueezy --version` prints the CLI version.',
					'USAGE',
				);
			}
			out.push(`--pull-version=${value}`);
			continue;
		}
		if (command === undefined && !arg.startsWith('-')) command = arg;
		out.push(arg);
		if (command === undefined && WITH_VALUE.has(arg) && i + 1 < argv.length) out.push(argv[++i]!);
	}
	return out;
}

function flagValue(name: string, value: string | undefined): string | undefined {
	if (value === undefined) return undefined;
	if (!/^\S+$/.test(value)) {
		throw configError(
			`${name} must be a single word without spaces, got "${value}".`,
			undefined,
			'USAGE',
		);
	}
	return value;
}

function parseUsage(argv: string[]) {
	try {
		return parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
	} catch (error) {
		throw configError((error as Error).message, 'Run `uisqueezy --help`.', 'USAGE');
	}
}

function reportError(error: unknown, io: Io, json: boolean): ExitCodeValue {
	const known = error instanceof CliError;
	const exitCode = known ? error.exitCode : ExitCode.NETWORK;
	const message = known
		? error.message
		: `Unexpected error: ${(error as Error)?.stack ?? String(error)}`;
	if (json) {
		const body = {
			error: {
				code: known ? (error.code ?? null) : 'INTERNAL',
				message,
				hint: known ? (error.hint ?? null) : null,
				exitCode,
			},
		};
		io.stdout.write(`${JSON.stringify(body, null, 2)}\n`);
	} else if (known && error.code === 'ABORTED') {
		// The prompt has already said it was cancelled.
	} else {
		io.stderr.write(`error: ${message}\n`);
		if (known && error.hint) io.stderr.write(`hint: ${error.hint}\n`);
	}
	return exitCode;
}
