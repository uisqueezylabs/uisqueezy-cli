/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { readdir } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';
import { FORMATS, type Format, type Output } from '@uisqueezy/config';
import { configError } from './errors.js';
import { readIfExists } from './files.js';

/** Short descriptions shown next to each format in prompts and help. */
export const FORMAT_HINTS: Record<Format, string> = {
	css: 'CSS custom properties',
	scss: 'Sass map and variables',
	tailwind: 'Tailwind CSS v4 @theme',
	ts: 'TypeScript module',
	js: 'JavaScript module with .d.ts',
	dtcg: 'W3C Design Tokens JSON',
	resolver: 'DTCG resolver with every mode',
	swift: 'iOS: SwiftUI and UIKit',
	kotlin: 'Android: Jetpack Compose',
};

export const DEFAULT_PATHS: Record<Format, (name: string) => string> = {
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

/** A new output with the options `init` and `add` set by default. */
export function newOutput(format: Format, path: string): Output {
	const output: Output = { format, path };
	if (format === 'js') output.options = { types: true };
	return output;
}

/** `acme-web` → `AcmeWeb` (Swift and Kotlin file names follow the type inside). */
export function pascal(name: string): string {
	const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
	const result = words.map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join('');
	return !result || /^\d/.test(result) ? `Design${result}` : result;
}

/** `AcmeWeb` → `acme-web` */
function kebab(name: string): string {
	return name
		.replace(/([a-z0-9])([A-Z])/g, '$1-$2')
		.replace(/[^A-Za-z0-9]+/g, '-')
		.replace(/^-|-$/g, '')
		.toLowerCase();
}

/**
 * The file name stem the existing outputs use (`src/styles/acme.css` → `acme`), so that new
 * outputs are named like the others without asking the API. `tokens` when nothing matches.
 */
export function nameFromOutputs(outputs: readonly Output[]): string {
	for (const output of outputs) {
		const file = basename(output.path ?? '');
		const native = /^(.+)Tokens\.(swift|kt)$/.exec(file);
		if (native) return kebab(native[1]!);
		const stem = file
			.replace(/^_/, '')
			.replace(/\.(tokens\.(ts|js|json)|resolver\.json|tailwind\.css|css|scss)$/, '');
		if (stem && stem !== file && stem !== 'tokens') return stem;
	}
	return 'tokens';
}

export function parseFormats(value: string | undefined): Format[] | undefined {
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
export async function suggestFormats(cwd: string): Promise<Format[]> {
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
export function toPosix(path: string, cwd: string): string {
	return relative(cwd, resolve(cwd, path)).split(sep).join('/');
}
