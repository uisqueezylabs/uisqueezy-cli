/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { readdir } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import {
	CONFIG_FILE_NAME,
	DEFAULT_API_URL,
	FORMATS,
	type Format,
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
import { Prompter } from '../prompt.js';

export interface InitOptions {
	yes: boolean;
	force: boolean;
	/** Comma-separated formats. */
	format?: string;
	/** Output path; only with a single format. */
	path?: string;
}

const DEFAULT_PATHS: Record<Format, (name: string) => string> = {
	css: (name) => `src/styles/${name}.css`,
	scss: (name) => `src/styles/_${name}.scss`,
	tailwind: (name) => `src/styles/${name}.tailwind.css`,
	ts: (name) => `src/tokens/${name}.tokens.ts`,
	js: (name) => `src/tokens/${name}.tokens.js`,
	dtcg: (name) => `tokens/${name}.tokens.json`,
	resolver: (name) => `tokens/${name}.resolver.json`,
	swift: (name) => `Sources/DesignTokens/${pascal(name)}Tokens.swift`,
	kotlin: (name) => `app/src/main/java/design/tokens/${pascal(name)}Tokens.kt`,
};

/** `acme-web` → `AcmeWeb` (Swift and Kotlin file names follow the type inside). */
function pascal(name: string): string {
	const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
	const result = words.map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join('');
	return !result || /^\d/.test(result) ? `Design${result}` : result;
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
		throw configError(
			`${CONFIG_FILE_NAME} already exists in ${io.cwd}.`,
			'Edit it, or pass --force to replace it.',
			'CONFIG_EXISTS',
		);
	}
	const requestedFormats = parseFormats(flags.format);
	if (flags.path && requestedFormats && requestedFormats.length !== 1) {
		throw configError('--path can only be used with a single --format.');
	}

	const prompt = interactive ? new Prompter(io) : null;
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
			report.info(
				'Create an access token under project settings → Access tokens (scope export:read).',
			);
			token = await prompt.secret('Access token (input hidden): ');
		}
		checkTokenShape(token, tokenFromPrompt ? 'The token' : options.tokenEnv);

		const apiUrl = resolveApiUrl(options, io);
		const client = new ApiClient({ apiUrl, token, fetch: io.fetch, sleep: io.sleep });
		const { project, token: tokenInfo } = await client.describeToken();
		report.info(`Project: ${project.name}${project.slug ? ` (${project.slug})` : ''}`);
		if (!tokenInfo.scopes.includes('export:read')) {
			report.problem(
				'warning: this token lacks the export:read scope; `uisqueezy pull` needs it. Create a token with export:read.',
			);
		}

		const suggested = await suggestFormats(io.cwd);
		let formats = requestedFormats ?? suggested;
		if (prompt && !requestedFormats) {
			const answer = await prompt.ask(`Formats (${FORMATS.join(', ')})`, suggested.join(','));
			formats = parseFormats(answer) ?? suggested;
		}

		const name = project.slug || 'tokens';
		const outputs: Output[] = [];
		for (const format of formats) {
			let path = flags.path ?? DEFAULT_PATHS[format](name);
			if (prompt && !flags.path) path = await prompt.ask(`Path for ${format}`, path);
			const output: Output = { format, path: toPosix(path, io.cwd) };
			if (format === 'js') output.options = { types: true };
			outputs.push(output);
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
		report.info(`Wrote ${CONFIG_FILE_NAME}.`);

		const gitignore = join(io.cwd, '.gitignore');
		const ignored = (await readIfExists(gitignore))?.toString('utf8') ?? null;
		const hasEntry = ignored?.split(/\r?\n/).some((l) => /^\/?\.uisqueezy\/?$/.test(l.trim()));
		if (!hasEntry) {
			const add = prompt
				? await prompt.confirm(`Add ${CACHE_DIR}/ (local download cache) to .gitignore?`, true)
				: true;
			if (add) {
				const prefix = ignored && !ignored.endsWith('\n') ? `${ignored}\n` : (ignored ?? '');
				await atomicWrite(gitignore, `${prefix}${CACHE_DIR}/\n`);
				report.info(`Added ${CACHE_DIR}/ to .gitignore.`);
			}
		}

		report.result({ config: configFile, project, outputs });
		report.info('');
		if (tokenFromPrompt) {
			report.info('The token was not saved. Set it before pulling:');
			report.info(
				`  export ${options.tokenEnv}=uisq_pat_…        (PowerShell: $env:${options.tokenEnv}="uisq_pat_…")`,
			);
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

function parseFormats(value: string | undefined): Format[] | undefined {
	if (value === undefined) return undefined;
	const list = [
		...new Set(
			value
				.split(',')
				.map((v) => v.trim().toLowerCase())
				.filter(Boolean),
		),
	];
	const unknown = list.filter((v) => !(FORMATS as readonly string[]).includes(v));
	if (unknown.length > 0) {
		throw configError(`Unknown format(s): ${unknown.join(', ')}. Use: ${FORMATS.join(', ')}.`);
	}
	if (list.length === 0) throw configError('No format given.');
	return list as Format[];
}

/**
 * Swift for an iOS project (Package.swift or an Xcode project), Kotlin for an Android or Gradle
 * project; otherwise Tailwind if the project uses tailwindcss, TypeScript if it uses typescript,
 * CSS when nothing else matches.
 */
async function suggestFormats(cwd: string): Promise<Format[]> {
	const native = await suggestNativeFormats(cwd);
	if (native.length > 0) return native;
	let deps: Record<string, unknown> = {};
	try {
		const pkg = JSON.parse(
			(await readIfExists(join(cwd, 'package.json')))?.toString('utf8') ?? '{}',
		);
		deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
	} catch {
		// no or invalid package.json
	}
	const formats: Format[] = [];
	if ('tailwindcss' in deps) formats.push('tailwind');
	if ('typescript' in deps) formats.push('ts');
	return formats.length > 0 ? formats : ['css'];
}

async function suggestNativeFormats(cwd: string): Promise<Format[]> {
	let entries: string[] = [];
	try {
		entries = await readdir(cwd);
	} catch {
		return [];
	}
	const formats: Format[] = [];
	if (
		entries.includes('Package.swift') ||
		entries.some((e) => /\.xcodeproj$|\.xcworkspace$/.test(e))
	) {
		formats.push('swift');
	}
	if (
		entries.some((e) => /^(settings|build)\.gradle(\.kts)?$/.test(e)) ||
		entries.includes('AndroidManifest.xml')
	) {
		formats.push('kotlin');
	}
	return formats;
}

/** Paths in the config are relative to it and use `/` on every OS. */
function toPosix(path: string, cwd: string): string {
	return relative(cwd, resolve(cwd, path)).split(sep).join('/');
}
