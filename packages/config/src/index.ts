/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
/**
 * `uisqueezy.config.json`: the single source of the schema, the TypeScript type and validation.
 * Used by the UISqueezy CLI and other UISqueezy integrations. Breaking changes only in a new major
 * version — see README.
 */
import { type Static, Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

/** Major version of this schema; also part of {@link SCHEMA_URL}. */
export const CONFIG_MAJOR = 1;
export const CONFIG_FILE_NAME = 'uisqueezy.config.json';
export const SCHEMA_URL = `https://unpkg.com/@uisqueezy/config@${CONFIG_MAJOR}/schema.json`;
export const DEFAULT_API_URL = 'https://api.uisqueezy.com';

/** Export formats (`GET /api/v1/ui/variables/:projectId/export?format=…`). */
export const FORMATS = [
	'css',
	'scss',
	'dtcg',
	'resolver',
	'tailwind',
	'ts',
	'js',
	'swift',
	'kotlin',
] as const;
export type Format = (typeof FORMATS)[number];

/** Formats that accept a `modes` selection (DTCG has the default mode only, resolver all modes). */
export const MODE_FORMATS: readonly Format[] = [
	'css',
	'scss',
	'tailwind',
	'ts',
	'js',
	'swift',
	'kotlin',
];

/** A lowercase Kotlin package, e.g. `com.acme.tokens`. */
export const KOTLIN_PACKAGE_PATTERN = '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)*$';

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';

const OutputOptionsSchema = Type.Object(
	{
		resetDefaults: Type.Optional(
			Type.Boolean({
				description:
					"tailwind only: reset Tailwind's default theme in the namespaces the project uses (e.g. no bg-red-500).",
			}),
		),
		types: Type.Optional(
			Type.Boolean({
				description: 'js only: also write the type declarations next to the file (`.d.ts`).',
			}),
		),
		packageName: Type.Optional(
			Type.String({
				pattern: KOTLIN_PACKAGE_PATTERN,
				maxLength: 200,
				description:
					'kotlin only: package of the generated file, e.g. "com.acme.tokens". Default: design.tokens.',
			}),
		),
	},
	{ additionalProperties: false, description: 'Format-specific options.' },
);

export const OutputSchema = Type.Object(
	{
		format: Type.Union(
			FORMATS.map((format) => Type.Literal(format)),
			{ description: `Export format: ${FORMATS.join(', ')}.` },
		),
		path: Type.Optional(
			Type.String({
				minLength: 1,
				description: 'File to write, relative to this config file.',
			}),
		),
		dir: Type.Optional(
			Type.String({
				minLength: 1,
				description: 'Reserved for multi-file formats; no current format writes a directory.',
			}),
		),
		modes: Type.Optional(
			Type.Array(
				Type.String({
					pattern: '^[^/\\s]+/[^/\\s]+$',
					description: 'A mode as "axis/mode", e.g. "theme/dark".',
				}),
				{
					minItems: 1,
					uniqueItems: true,
					description:
						'Only these modes (the default mode is always included). Omit for all modes. css, scss, tailwind, ts, js, swift and kotlin only.',
				},
			),
		),
		options: Type.Optional(OutputOptionsSchema),
	},
	{ additionalProperties: false },
);

export const ConfigSchema = Type.Object(
	{
		$schema: Type.Optional(Type.String({ description: 'JSON Schema of this file.' })),
		projectId: Type.String({
			pattern: UUID,
			description: 'UISqueezy project id. The access token must belong to this project.',
		}),
		apiUrl: Type.Optional(
			Type.String({
				pattern: '^https?://',
				description: `API base URL. Default: ${DEFAULT_API_URL}.`,
			}),
		),
		version: Type.Optional(
			Type.String({
				pattern: '^\\S+$',
				maxLength: 64,
				description:
					'Pull this release (its version, e.g. "1.2.0") instead of the current tokens. Not together with "branch".',
			}),
		),
		branch: Type.Optional(
			Type.String({
				pattern: '^\\S+$',
				maxLength: 80,
				description:
					'Pull this branch (its slug) instead of main. "main" is the same as leaving it out. Not together with "version".',
			}),
		),
		outputs: Type.Array(OutputSchema, {
			minItems: 1,
			description: 'Files the CLI writes.',
		}),
	},
	{
		$id: SCHEMA_URL,
		title: 'UISqueezy config',
		description:
			'Configuration of the UISqueezy CLI (uisqueezy.config.json). The access token is never stored here: use the UISQUEEZY_TOKEN environment variable.',
		additionalProperties: false,
	},
);

export type UisqueezyConfig = Static<typeof ConfigSchema>;
export type Output = Static<typeof OutputSchema>;

export interface ConfigError {
	/** Location in the file, e.g. `outputs[1].format`; empty for the whole file. */
	path: string;
	message: string;
	/** `TOKEN_IN_CONFIG` for a secret in the file; `SCHEMA` otherwise. */
	code: 'TOKEN_IN_CONFIG' | 'SCHEMA';
}

export type ValidationResult =
	| { ok: true; config: UisqueezyConfig }
	| { ok: false; errors: ConfigError[] };

const SECRET_KEY = /^(token|access[-_]?token|api[-_]?key|secret|authorization|password)$/i;

/** Validates a parsed config file: the schema plus rules JSON Schema cannot express well. */
export function validateConfig(input: unknown): ValidationResult {
	const secrets = findSecretKeys(input, '');
	if (secrets.length > 0) {
		return {
			ok: false,
			errors: secrets.map((path) => ({
				path,
				code: 'TOKEN_IN_CONFIG',
				message:
					'Do not put access tokens in the config file. Remove this field and set the UISQUEEZY_TOKEN environment variable instead.',
			})),
		};
	}

	const errors = schemaErrors(input);
	if (errors.length > 0) return { ok: false, errors };

	const config = input as UisqueezyConfig;
	if (config.version !== undefined && config.branch !== undefined) {
		errors.push({
			path: 'branch',
			message: 'Use "version" (a release) or "branch", not both.',
			code: 'SCHEMA',
		});
	}
	const seen = new Map<string, number>();
	config.outputs.forEach((output, index) => {
		const at = `outputs[${index}]`;
		const error = (field: string, message: string) =>
			errors.push({ path: field ? `${at}.${field}` : at, message, code: 'SCHEMA' });

		if (output.dir !== undefined) {
			error(
				'dir',
				`"dir" is reserved for multi-file formats; ${output.format} writes one file, so use "path".`,
			);
		} else if (output.path === undefined) {
			error('', 'Missing "path": the file to write, relative to the config file.');
		}
		if (output.modes && !MODE_FORMATS.includes(output.format)) {
			error(
				'modes',
				`"modes" is not supported for ${output.format} (only ${MODE_FORMATS.join(', ')}).`,
			);
		}
		if (output.options?.resetDefaults !== undefined && output.format !== 'tailwind') {
			error('options.resetDefaults', '"resetDefaults" applies to the tailwind format only.');
		}
		if (output.options?.types !== undefined && output.format !== 'js') {
			error('options.types', '"types" applies to the js format only.');
		}
		if (output.options?.packageName !== undefined && output.format !== 'kotlin') {
			error('options.packageName', '"packageName" applies to the kotlin format only.');
		}

		const files = output.path ? [output.path] : [];
		if (output.path && output.format === 'js' && output.options?.types) {
			files.push(typesPathFor(output.path));
		}
		for (const file of files) {
			const key = normalizePath(file);
			const previous = seen.get(key);
			if (previous !== undefined) {
				error('path', `"${file}" is also written by outputs[${previous}].`);
			} else {
				seen.set(key, index);
			}
		}
	});

	return errors.length > 0 ? { ok: false, errors } : { ok: true, config };
}

/** `tokens.js` → `tokens.d.ts`, `tokens.mjs` → `tokens.d.mts`, `tokens.cjs` → `tokens.d.cts`. */
export function typesPathFor(path: string): string {
	const match = /\.([mc]?)js$/i.exec(path);
	return match ? `${path.slice(0, match.index)}.d.${match[1]}ts` : `${path}.d.ts`;
}

function normalizePath(path: string): string {
	return path
		.replace(/\\/g, '/')
		.replace(/^(\.\/)+/, '')
		.toLowerCase();
}

function findSecretKeys(value: unknown, at: string): string[] {
	if (Array.isArray(value)) {
		return value.flatMap((item, index) => findSecretKeys(item, `${at}[${index}]`));
	}
	if (value === null || typeof value !== 'object') return [];
	return Object.entries(value).flatMap(([key, child]) => {
		const path = at ? `${at}.${key}` : key;
		return SECRET_KEY.test(key) ? [path] : findSecretKeys(child, path);
	});
}

/** TypeBox errors as `{ path: "outputs[0].format", message }`, one per location. */
function schemaErrors(input: unknown): ConfigError[] {
	if (input === null || typeof input !== 'object' || Array.isArray(input)) {
		return [{ path: '', message: 'The config must be a JSON object.', code: 'SCHEMA' }];
	}
	const byPath = new Map<string, ConfigError>();
	for (const error of Value.Errors(ConfigSchema, input)) {
		const path = toDotPath(error.path);
		if (byPath.has(path)) continue;
		byPath.set(path, { path, message: describe(path, error.message, error.value), code: 'SCHEMA' });
	}
	return [...byPath.values()];
}

function describe(path: string, message: string, value: unknown): string {
	const field = path.split('.').pop() ?? '';
	if (/^Expected required property/i.test(message)) return `Missing required field "${field}".`;
	if (/\.format$/.test(path))
		return `Unknown format ${JSON.stringify(value)}; use one of: ${FORMATS.join(', ')}.`;
	if (field === 'projectId')
		return 'projectId must be the project UUID (project settings → Access tokens).';
	if (/^outputs\[\d+\]\.modes\[\d+\]$/.test(path))
		return `Mode ${JSON.stringify(value)} must look like "axis/mode", e.g. "theme/dark".`;
	if (path === 'outputs' && Array.isArray(value)) {
		return 'outputs must list at least one file, e.g. { "format": "css", "path": "src/tokens.css" }.';
	}
	if (field === 'version' && path === 'version')
		return 'version must be a release version without spaces, e.g. "1.2.0".';
	if (field === 'branch' && path === 'branch')
		return 'branch must be a branch slug without spaces, e.g. "dark-mode".';
	if (field === 'apiUrl') return 'apiUrl must start with https:// (or http:// for local servers).';
	if (field === 'packageName')
		return 'packageName must be a lowercase Kotlin package such as "com.acme.tokens".';
	if (/^Unexpected property/i.test(message)) return `Unknown field "${field}".`;
	return message;
}

/** `/outputs/0/format` → `outputs[0].format`. */
function toDotPath(pointer: string): string {
	return pointer
		.split('/')
		.slice(1)
		.map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
		.reduce(
			(acc, part) => (/^\d+$/.test(part) ? `${acc}[${part}]` : acc ? `${acc}.${part}` : part),
			'',
		);
}
