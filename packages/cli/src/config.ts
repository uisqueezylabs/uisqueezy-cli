/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { access } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import {
	CONFIG_FILE_NAME,
	type Format,
	typesPathFor,
	type UisqueezyConfig,
	validateConfig,
} from '@uisqueezy/config';
import type { ExportRequest } from './api.js';
import { configError } from './errors.js';
import { readIfExists } from './files.js';

export interface LoadedConfig {
	/** Absolute path of the config file. */
	file: string;
	/** Directory of the config file: output paths and the cache are relative to it. */
	dir: string;
	config: UisqueezyConfig;
}

/** Where the tokens come from: a release, a branch, or main (both unset). */
export interface Source {
	version?: string;
	branch?: string;
}

/** `--version` / `--branch` replace the config's choice; `main` is the same as no branch. */
export function sourceOf(config: UisqueezyConfig, flags: Source = {}): Source {
	const chosen = flags.version || flags.branch ? flags : config;
	if (chosen.version) return { version: chosen.version };
	if (chosen.branch && chosen.branch.toLowerCase() !== 'main') return { branch: chosen.branch };
	return {};
}

export function describeSource(source: Source): string {
	if (source.version) return `release ${source.version}`;
	return source.branch ? `branch ${source.branch}` : 'main';
}

/** One file the CLI writes; `js` with `types` produces two. */
export interface Target {
	format: Format | 'dts';
	/** Path as shown to people and used as the cache key: relative to the config, `/` separators. */
	path: string;
	absolute: string;
	request: ExportRequest;
}

const exists = (file: string) =>
	access(file).then(
		() => true,
		() => false,
	);

/** `--config` if given, otherwise the nearest uisqueezy.config.json from cwd upwards. */
export async function findConfig(cwd: string, explicit?: string): Promise<string | null> {
	if (explicit) return resolve(cwd, explicit);
	for (let dir = resolve(cwd); ; dir = dirname(dir)) {
		const candidate = join(dir, CONFIG_FILE_NAME);
		if (await exists(candidate)) return candidate;
		if (dirname(dir) === dir) return null;
	}
}

export async function loadConfig(cwd: string, explicit?: string): Promise<LoadedConfig> {
	const file = await findConfig(cwd, explicit);
	if (!file) {
		throw configError(
			`No ${CONFIG_FILE_NAME} found in ${cwd} or its parent directories.`,
			'Run `uisqueezy init` to create one, or pass --config <path>.',
			'NO_CONFIG',
		);
	}
	const raw = await readIfExists(file);
	if (!raw) throw configError(`Config file not found: ${file}`, undefined, 'NO_CONFIG');

	let parsed: unknown;
	try {
		const text = raw.toString('utf8');
		parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
	} catch (error) {
		throw configError(
			`${file} is not valid JSON: ${(error as Error).message}`,
			undefined,
			'INVALID_JSON',
		);
	}
	const result = validateConfig(parsed);
	if (!result.ok) {
		const lines = result.errors.map((e) => `  ${e.path || '(file)'}: ${e.message}`);
		const tokenInConfig = result.errors.some((e) => e.code === 'TOKEN_IN_CONFIG');
		throw configError(
			`${file} is invalid:\n${lines.join('\n')}`,
			tokenInConfig
				? 'Never commit tokens: if this file was committed, revoke the token.'
				: undefined,
			tokenInConfig ? 'TOKEN_IN_CONFIG' : 'INVALID_CONFIG',
		);
	}
	return { file, dir: dirname(file), config: result.config };
}

export function targetsOf(
	{ dir, config }: LoadedConfig,
	source: Source = sourceOf(config),
): Target[] {
	return config.outputs.flatMap((output) => {
		const request: ExportRequest = {
			projectId: config.projectId,
			format: output.format,
			...(output.modes ? { modes: output.modes } : {}),
			...(output.options?.resetDefaults ? { resetDefaults: true } : {}),
			...(output.options?.packageName ? { packageName: output.options.packageName } : {}),
			...source,
		};
		const main = target(dir, output.path!, request);
		if (output.format !== 'js' || !output.options?.types) return [main];
		return [main, target(dir, typesPathFor(output.path!), { ...request, format: 'dts' })];
	});
}

function target(dir: string, path: string, request: ExportRequest): Target {
	const absolute = resolve(dir, path);
	const display = relative(dir, absolute).split(sep).join('/');
	return { format: request.format, path: display || path, absolute, request };
}
