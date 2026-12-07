/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { join } from 'node:path';
import {
	CONFIG_FILE_NAME,
	DEFAULT_API_URL,
	FORMATS,
	type Output,
	SCHEMA_URL,
	type UisqueezyConfig,
	validateConfig,
} from '@uisqueezy/config';
import { ApiClient, normalizeApiUrl } from '../api.js';
import { CACHE_DIR } from '../cache.js';
import {
	checkTokenShape,
	type GlobalOptions,
	type Io,
	Reporter,
	resolveApiUrl,
	tokenFromEnv,
} from '../context.js';
import { CliError, configError, ExitCode, type ExitCodeValue } from '../errors.js';
import { atomicWrite, readIfExists } from '../files.js';
import {
	DEFAULT_PATHS,
	FORMAT_HINTS,
	newOutput,
	parseFormats,
	suggestFormats,
	toPosix,
} from '../formats.js';
import { Prompter } from '../prompt.js';
import { add } from './add.js';
import { pull } from './pull.js';

export interface InitOptions {
	yes: boolean;
	force: boolean;
	/** Comma-separated formats. */
	format?: string;
	/** Output path; only with a single format. */
	path?: string;
}

/**
 * Creates uisqueezy.config.json in the current directory. The token comes from the environment
 * (or a hidden prompt) and is never written anywhere; the project is taken from the token.
 */
export async function init(
	options: GlobalOptions,
	io: Io,
	flags: InitOptions,
): Promise<ExitCodeValue> {
	const report = new Reporter(io, options);
	const interactive = io.interactive && !flags.yes;
	if (!io.interactive && !flags.yes) {
		throw configError(
			'`uisqueezy init` is interactive, but this is not a terminal.',
			'Pass --yes (and --format / --path) to run it without prompts.',
			'NOT_INTERACTIVE',
		);
	}

	const configFile = join(io.cwd, CONFIG_FILE_NAME);
	if (!flags.force && (await readIfExists(configFile))) {
		// In a terminal, offer to add formats to the existing config instead of failing.
		if (interactive && !flags.format && !flags.path) {
			const prompt = new Prompter(io);
			prompt.intro('uisqueezy init');
			prompt.info(`${CONFIG_FILE_NAME} already exists in this directory.`);
			if (await prompt.confirm('Add formats to it?', true)) {
				return await add(
					{ ...options, config: configFile },
					io,
					{ yes: false, formats: [], pull: false },
					{ prompt },
				);
			}
			prompt.outro('Nothing changed. To start over, run `uisqueezy init --force`.');
			return ExitCode.OK;
		}
		throw configError(
			`${CONFIG_FILE_NAME} already exists in ${io.cwd}.`,
			'Add a format with `uisqueezy add <format>`, or pass --force to replace it.',
			'CONFIG_EXISTS',
		);
	}
	const requestedFormats = parseFormats(flags.format);
	if (flags.path && requestedFormats && requestedFormats.length !== 1) {
		throw configError('--path can only be used with a single --format.');
	}

	const prompt = interactive ? new Prompter(io) : null;
	prompt?.intro('uisqueezy init');
	try {
		let token = tokenFromEnv(options, io);
		const tokenFromPrompt = !token;
		if (!token) {
			if (!prompt) {
				throw new CliError(
					`No access token: ${options.tokenEnv} is not set.`,
					ExitCode.AUTH,
					`Set ${options.tokenEnv}=uisq_pat_… (project settings → Access tokens, scope export:read).`,
					'NO_TOKEN',
				);
			}
			prompt.info(
				'Create an access token under project settings → Access tokens (scope export:read).',
			);
			token = await prompt.secret('Access token');
		}
		checkTokenShape(token, tokenFromPrompt ? 'The token' : options.tokenEnv);

		const apiUrl = resolveApiUrl(options, io);
		const client = new ApiClient({ apiUrl, token, fetch: io.fetch, sleep: io.sleep });
		const projectLine = ({ project }: Awaited<ReturnType<typeof client.describeToken>>) =>
			`Project: ${project.name}${project.slug ? ` (${project.slug})` : ''}`;
		const described = prompt
			? await prompt.spin(
					'Checking the token',
					() => client.describeToken(),
					projectLine,
					'Token check failed',
				)
			: await client.describeToken();
		const { project, token: tokenInfo } = described;
		if (!prompt) report.info(projectLine(described));
		if (!tokenInfo.scopes.includes('export:read')) {
			const warning =
				'This token lacks the export:read scope; `uisqueezy pull` needs it. Create a token with export:read.';
			if (prompt) prompt.warn(warning);
			else report.problem(`warning: ${warning}`);
		}

		const suggested = await suggestFormats(io.cwd);
		let formats = requestedFormats ?? suggested;
		if (prompt && !requestedFormats) {
			formats = await prompt.choose(
				'Which formats do you need?',
				FORMATS.map((f) => ({ value: f, label: f, hint: FORMAT_HINTS[f] })),
				suggested,
			);
		}

		const name = project.slug || 'tokens';
		const outputs: Output[] = [];
		for (const format of formats) {
			let path = flags.path ?? DEFAULT_PATHS[format](name);
			if (prompt && !flags.path) path = await prompt.ask(`Where should ${format} go?`, path);
			outputs.push(newOutput(format, toPosix(path, io.cwd)));
		}

		const config: UisqueezyConfig = {
			$schema: SCHEMA_URL,
			projectId: project.id,
			...(normalizeApiUrl(apiUrl) !== DEFAULT_API_URL ? { apiUrl: normalizeApiUrl(apiUrl) } : {}),
			outputs,
		};
		const valid = validateConfig(config);
		if (!valid.ok) {
			throw configError(valid.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
		}
		await atomicWrite(configFile, `${JSON.stringify(config, null, 2)}\n`);
		if (prompt) prompt.success(`Wrote ${CONFIG_FILE_NAME}.`);
		else report.info(`Wrote ${CONFIG_FILE_NAME}.`);

		const gitignore = join(io.cwd, '.gitignore');
		const ignored = (await readIfExists(gitignore))?.toString('utf8') ?? null;
		const hasEntry = ignored?.split(/\r?\n/).some((l) => /^\/?\.uisqueezy\/?$/.test(l.trim()));
		if (!hasEntry) {
			const addEntry = prompt
				? await prompt.confirm(`Add ${CACHE_DIR}/ (local download cache) to .gitignore?`, true)
				: true;
			if (addEntry) {
				const prefix = ignored && !ignored.endsWith('\n') ? `${ignored}\n` : (ignored ?? '');
				await atomicWrite(gitignore, `${prefix}${CACHE_DIR}/\n`);
				if (!prompt) report.info(`Added ${CACHE_DIR}/ to .gitignore.`);
			}
		}

		report.result({ config: configFile, project, outputs });

		const setToken = [
			`export ${options.tokenEnv}=uisq_pat_…`,
			`PowerShell: $env:${options.tokenEnv}="uisq_pat_…"`,
		];
		if (prompt) {
			if (await prompt.confirm('Pull the files now?', true)) {
				// The token from the prompt is used for this pull only; it is never saved.
				const env = { ...io.env, [options.tokenEnv]: token };
				const code = await pull(options, { ...io, env }, { check: false, prompt });
				if (code !== ExitCode.OK) return code;
			}
			const next = [
				...(tokenFromPrompt
					? [
							'The token was not saved. Set it before the next pull:',
							...setToken.map((l) => `  ${l}`),
							'',
						]
					: []),
				'uisqueezy pull            download the files again',
				'uisqueezy add <format>    add another format',
				'uisqueezy pull --check    in CI: fail when files are out of date',
				'',
				`In CI, store the token as a secret named ${options.tokenEnv}.`,
			];
			prompt.note(next.join('\n'), 'Next steps');
			prompt.outro('Done.');
			return ExitCode.OK;
		}

		report.info('');
		if (tokenFromPrompt) {
			report.info('The token was not saved. Set it before pulling:');
			report.info(`  ${setToken[0]}        (${setToken[1]})`);
		}
		report.info('Next:');
		report.info('  uisqueezy pull            download the files');
		report.info('  uisqueezy pull --check    in CI: fail when the committed files are out of date');
		report.info(`In CI, store the token as a secret named ${options.tokenEnv}.`);
		return ExitCode.OK;
	} finally {
		prompt?.close();
	}
}
