/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { describe, expect, it } from 'vitest';
import { ConfigSchema, SCHEMA_URL, typesPathFor, validateConfig } from './index.js';

const projectId = '47b1dffa-0341-4ad4-9721-03e21852d264';
const valid = {
	$schema: SCHEMA_URL,
	projectId,
	outputs: [
		{ format: 'tailwind', path: 'src/styles/acme.tailwind.css', options: { resetDefaults: true } },
		{ format: 'ts', path: 'src/tokens/acme.tokens.ts', modes: ['theme/dark'] },
		{ format: 'js', path: 'dist/acme.tokens.js', options: { types: true } },
		{ format: 'css', path: 'src/styles/acme.css' },
		{ format: 'dtcg', path: 'tokens/acme.tokens.json' },
	],
};

const errorsOf = (input: unknown) => {
	const result = validateConfig(input);
	return result.ok ? [] : result.errors.map(({ path, message }) => `${path}: ${message}`);
};

describe('validateConfig', () => {
	it('accepts a valid config', () => {
		expect(validateConfig(valid)).toEqual({ ok: true, config: valid });
	});

	it('rejects tokens anywhere in the file with a dedicated code', () => {
		const result = validateConfig({
			...valid,
			token: 'uisq_pat_x',
			outputs: [{ ...valid.outputs[0], apiKey: 'x' }],
		});
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.map((e) => [e.code, e.path])).toEqual([
			['TOKEN_IN_CONFIG', 'outputs[0].apiKey'],
			['TOKEN_IN_CONFIG', 'token'],
		]);
		expect(result.errors[0]!.message).toContain('UISQUEEZY_TOKEN');
	});

	it('explains schema errors with the location', () => {
		expect(
			errorsOf({
				projectId: 'nope',
				outputs: [
					{ format: 'xml', path: 'a' },
					{ format: 'ts', path: 'b', modes: ['dark'], extra: 1 },
				],
			}),
		).toEqual([
			'projectId: projectId must be the project UUID (project settings → Access tokens).',
			'outputs[0].format: Unknown format "xml"; use one of: css, scss, dtcg, resolver, tailwind, ts, js, swift, kotlin.',
			'outputs[1].extra: Unknown field "extra".',
			'outputs[1].modes[0]: Mode "dark" must look like "axis/mode", e.g. "theme/dark".',
		]);
		expect(errorsOf({ outputs: [] })[0]).toBe('projectId: Missing required field "projectId".');
		expect(errorsOf([])).toEqual([': The config must be a JSON object.']);
		expect(errorsOf({ projectId: '47b1dffa-0341-4ad4-9721-03e21852d264', outputs: [] })).toEqual([
			'outputs: outputs must list at least one file, e.g. { "format": "css", "path": "src/tokens.css" }.',
		]);
	});

	it('checks rules per format: path vs dir, modes, options, duplicate files', () => {
		expect(
			errorsOf({
				projectId,
				outputs: [
					{ format: 'css' },
					{ format: 'css', dir: 'out' },
					{ format: 'dtcg', path: 'a.json', modes: ['theme/dark'] },
					{ format: 'ts', path: 'a.ts', options: { resetDefaults: true, types: true } },
					{ format: 'js', path: 'x/t.js', options: { types: true } },
					{ format: 'ts', path: './X/T.d.ts' },
				],
			}),
		).toEqual([
			'outputs[0]: Missing "path": the file to write, relative to the config file.',
			'outputs[1].dir: "dir" is reserved for multi-file formats; css writes one file, so use "path".',
			'outputs[2].modes: "modes" is not supported for dtcg (only css, scss, tailwind, ts, js, swift, kotlin).',
			'outputs[3].options.resetDefaults: "resetDefaults" applies to the tailwind format only.',
			'outputs[3].options.types: "types" applies to the js format only.',
			'outputs[5].path: "./X/T.d.ts" is also written by outputs[4].',
		]);
	});
});

describe('schema', () => {
	it('is plain JSON Schema with the versioned $id', () => {
		const json = JSON.parse(JSON.stringify(ConfigSchema));
		expect(json.$id).toBe('https://unpkg.com/@uisqueezy/config@1/schema.json');
		expect(json.required).toEqual(['projectId', 'outputs']);
		expect(json.properties.outputs.items.properties.format.anyOf).toHaveLength(9);
	});

	it('accepts swift and kotlin, with packageName for kotlin only', () => {
		expect(
			validateConfig({
				projectId,
				outputs: [
					{ format: 'swift', path: 'Sources/Tokens/AcmeTokens.swift', modes: ['theme/dark'] },
					{
						format: 'kotlin',
						path: 'app/AcmeTokens.kt',
						options: { packageName: 'com.acme.tokens' },
					},
				],
			}).ok,
		).toBe(true);
		expect(
			errorsOf({
				projectId,
				outputs: [
					{ format: 'swift', path: 'a.swift', options: { packageName: 'com.acme' } },
					{ format: 'kotlin', path: 'b.kt', options: { packageName: 'Com.Acme' } },
				],
			}),
		).toEqual([
			'outputs[1].options.packageName: packageName must be a lowercase Kotlin package such as "com.acme.tokens".',
		]);
		expect(
			errorsOf({
				projectId,
				outputs: [{ format: 'swift', path: 'a.swift', options: { packageName: 'com.acme' } }],
			}),
		).toEqual(['outputs[0].options.packageName: "packageName" applies to the kotlin format only.']);
	});

	it('accepts a release version or a branch, not both', () => {
		const outputs = [{ format: 'css', path: 'a.css' }];
		expect(validateConfig({ projectId, version: '1.2.0', outputs }).ok).toBe(true);
		expect(validateConfig({ projectId, branch: 'dark-mode', outputs }).ok).toBe(true);
		expect(errorsOf({ projectId, version: '1.2.0', branch: 'dark-mode', outputs })).toEqual([
			'branch: Use "version" (a release) or "branch", not both.',
		]);
		expect(errorsOf({ projectId, version: '1.2 beta', branch: '', outputs })).toEqual([
			'version: version must be a release version without spaces, e.g. "1.2.0".',
			'branch: branch must be a branch slug without spaces, e.g. "dark-mode".',
		]);
	});

	it('typesPathFor', () => {
		expect(typesPathFor('a/t.js')).toBe('a/t.d.ts');
		expect(typesPathFor('t.mjs')).toBe('t.d.mts');
		expect(typesPathFor('t.cjs')).toBe('t.d.cts');
	});
});
