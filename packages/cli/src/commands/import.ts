/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';
import { ApiClient, type ImportFile, type ImportIssue, type ImportReport } from '../api.js';
import { findConfig, loadConfig } from '../config.js';
import { type GlobalOptions, type Io, Reporter, requireToken, resolveApiUrl } from '../context.js';
import { CliError, configError, ExitCode, type ExitCodeValue } from '../errors.js';

export interface ImportOptions {
	paths: string[];
	dryRun: boolean;
	branch?: string;
}

/**
 * Sends DTCG or Tokens Studio files to the project's import. A token imports into a branch only,
 * so a real import needs `--branch`; `--dry-run` writes nothing and may compare with main.
 */
export async function importTokens(
	options: GlobalOptions,
	io: Io,
	command: ImportOptions,
): Promise<ExitCodeValue> {
	const report = new Reporter(io, options);
	if (command.paths.length === 0) {
		throw configError(
			'Name the token files to import, e.g. `uisqueezy import tokens.json --branch my-branch`.',
			'A folder imports every .json file in it (Tokens Studio multi-file sets).',
			'USAGE',
		);
	}
	const toMain = !command.branch || command.branch === 'main';
	if (toMain && !command.dryRun) {
		throw configError(
			'Imports go to a branch: pass --branch <slug>.',
			'Create the branch on the project’s Branches page and merge it with a change request. Add --dry-run to preview against main.',
			'BRANCH_REQUIRED',
		);
	}

	const files = await collectFiles(io.cwd, command.paths);
	const configFile = await findConfig(io.cwd, options.config);
	const loaded = configFile ? await loadConfig(io.cwd, options.config) : null;
	const client = new ApiClient({
		apiUrl: resolveApiUrl(options, io, loaded?.config.apiUrl),
		token: requireToken(options, io),
		fetch: io.fetch,
		sleep: io.sleep,
	});
	const projectId = loaded?.config.projectId ?? (await tokenProject(client));

	const result = await client.importTokens({
		projectId,
		files,
		dryRun: command.dryRun,
		branch: toMain ? undefined : command.branch,
	});
	const target = toMain ? 'main' : (command.branch as string);
	report.result({ projectId, branch: target, ...result });
	printReport(report, result, target, files.length);
	return ExitCode.OK;
}

async function tokenProject(client: ApiClient): Promise<string> {
	const info = await client.describeToken();
	if (!info.token.scopes.includes('tokens:write')) {
		throw new CliError(
			'This token cannot import: it lacks the tokens:write scope.',
			ExitCode.AUTH,
			'Create a CLI token with "Can import into branches" under the project’s Integrations → CLI.',
			'INSUFFICIENT_SCOPE',
		);
	}
	return info.project.id;
}

/** Files by their path; a folder adds its .json files with paths relative to it. */
export async function collectFiles(cwd: string, paths: string[]): Promise<ImportFile[]> {
	const files: ImportFile[] = [];
	for (const path of paths) {
		const absolute = resolve(cwd, path);
		const info = await stat(absolute).catch(() => null);
		if (!info) throw configError(`File not found: ${path}`, undefined, 'FILE_NOT_FOUND');
		if (info.isDirectory()) {
			const found = await jsonFiles(absolute);
			if (found.length === 0) {
				throw configError(`No .json files in ${path}`, undefined, 'FILE_NOT_FOUND');
			}
			for (const file of found) {
				files.push({
					name: relative(absolute, file).split(sep).join('/'),
					content: await readFile(file),
				});
			}
		} else {
			files.push({ name: basename(absolute), content: await readFile(absolute) });
		}
	}
	const names = new Set<string>();
	for (const { name } of files) {
		if (names.has(name)) {
			throw configError(
				`Two files are named ${name}.`,
				'Pass their folder instead, so each keeps its relative path.',
				'USAGE',
			);
		}
		names.add(name);
	}
	return files;
}

async function jsonFiles(dir: string): Promise<string[]> {
	const out: string[] = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
		const path = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...(await jsonFiles(path)));
		else if (entry.isFile() && entry.name.endsWith('.json')) out.push(path);
	}
	return out.sort();
}

function printReport(report: Reporter, result: ImportReport, target: string, files: number): void {
	report.info(
		result.dryRun
			? `Dry run against ${target}: nothing was written.`
			: `Imported into ${target === 'main' ? 'main' : `branch ${target}`}.`,
	);
	report.info(
		`Source   ${result.source.kind}, ${files} file${files === 1 ? '' : 's'}, ${result.source.tokens} token${result.source.tokens === 1 ? '' : 's'}`,
	);
	report.info('');
	const verb = result.dryRun ? ['would create', 'would update'] : ['created', 'updated'];
	const rows = [
		['', verb[0]!, verb[1]!, 'unchanged'],
		[
			'Collections',
			String(result.collections.created.length),
			String(result.collections.updated.length),
			'—',
		],
		[
			'Variables',
			String(result.variables.created),
			String(result.variables.updated),
			String(result.variables.unchanged),
		],
		[
			'Styles',
			String(result.styles.created),
			String(result.styles.updated),
			String(result.styles.unchanged),
		],
	];
	for (const line of table(rows, [false, true, true, true])) report.info(`  ${line}`);

	issues(report, 'Skipped (not imported)', result.skipped);
	issues(report, 'Warnings', result.warnings);
	if (result.changeSetId) report.info(`\nChange set ${result.changeSetId}`);
	if (!result.dryRun && target !== 'main') {
		report.info('Review the branch in UISqueezy and merge it with a change request.');
	}
}

function issues(report: Reporter, title: string, list: ImportIssue[]): void {
	if (list.length === 0) return;
	report.info(`\n${title} (${list.length})`);
	const rows = [
		['CODE', 'PATH', 'MESSAGE'],
		...list.map((i) => [i.code, i.path ?? i.file ?? '—', i.message]),
	];
	for (const line of table(rows, [false, false, false])) report.info(`  ${line}`);
}

/** Pads columns to one width; the last column is not padded. */
function table(rows: string[][], alignRight: boolean[]): string[] {
	const widths = rows[0]!.map((_, c) => Math.max(...rows.map((r) => r[c]!.length)));
	return rows.map((row) =>
		row
			.map((cell, c) =>
				c === row.length - 1 && !alignRight[c]
					? cell
					: alignRight[c]
						? cell.padStart(widths[c]!)
						: cell.padEnd(widths[c]!),
			)
			.join('  ')
			.trimEnd(),
	);
}
