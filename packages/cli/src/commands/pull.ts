/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { ApiClient } from '../api.js';
import { type CacheState, loadCache, saveCache } from '../cache.js';
import { loadConfig, targetsOf } from '../config.js';
import { type GlobalOptions, type Io, Reporter, requireToken, resolveApiUrl } from '../context.js';
import { ExitCode, type ExitCodeValue } from '../errors.js';
import { atomicWrite, contentHash, readIfExists } from '../files.js';

/**
 * - `created` / `updated`: written (pull).
 * - `unchanged`: the local file already has the current content.
 * - `missing` / `differs`: the local file is absent or out of date (`--check`, nothing written).
 */
export type FileStatus = 'created' | 'updated' | 'unchanged' | 'missing' | 'differs';

export interface PullResult {
	format: string;
	path: string;
	status: FileStatus;
	/** The server answered 304 Not Modified (nothing downloaded). */
	notModified: boolean;
}

export async function pull(
	options: GlobalOptions,
	io: Io,
	{ check }: { check: boolean },
): Promise<ExitCodeValue> {
	const report = new Reporter(io, options);
	const loaded = await loadConfig(io.cwd, options.config);
	const client = new ApiClient({
		apiUrl: resolveApiUrl(options, io, loaded.config.apiUrl),
		token: requireToken(options, io),
		fetch: io.fetch,
		sleep: io.sleep,
	});
	const cache = await loadCache(loaded.dir);
	const results: PullResult[] = [];

	try {
		for (const target of targetsOf(loaded)) {
			const url = client.exportUrl(target.request);
			const local = await readIfExists(target.absolute);
			const localHash = local ? contentHash(local) : null;
			const cached = cache.files[target.path];
			// The ETag only stands for the local file if that file is still what we wrote.
			const etag =
				cached && cached.request === url && cached.sha256 === localHash ? cached.etag : undefined;

			const response = await client.export(url, etag);
			const result = { format: target.format, path: target.path };
			if (response.status === 304) {
				results.push({ ...result, status: 'unchanged', notModified: true });
				if (!check) remember(cache, target.path, url, response.etag, localHash!);
				continue;
			}

			const remoteHash = contentHash(response.body);
			if (localHash === remoteHash) {
				results.push({ ...result, status: 'unchanged', notModified: false });
			} else if (check) {
				results.push({ ...result, status: local ? 'differs' : 'missing', notModified: false });
				continue;
			} else {
				await atomicWrite(target.absolute, response.body);
				results.push({ ...result, status: local ? 'updated' : 'created', notModified: false });
			}
			if (!check) remember(cache, target.path, url, response.etag, remoteHash);
		}
	} finally {
		if (!check) await saveCache(loaded.dir, cache);
	}

	const outOfDate = results.filter((r) => r.status === 'missing' || r.status === 'differs');
	const written = results.filter((r) => r.status === 'created' || r.status === 'updated');
	report.result({
		command: check ? 'pull --check' : 'pull',
		ok: outOfDate.length === 0,
		files: results,
	});

	const width = Math.max(...results.map((r) => r.status.length));
	for (const r of results) {
		const line = `${r.status.padEnd(width)}  ${r.path}`;
		if (check && (r.status === 'missing' || r.status === 'differs')) report.problem(line);
		else report.info(line);
	}

	if (check) {
		if (outOfDate.length > 0) {
			report.problem(
				`\n${outOfDate.length} of ${results.length} file(s) out of date with UISqueezy. Run \`uisqueezy pull\` and commit the result.`,
			);
			return ExitCode.DIFFERENCES;
		}
		report.info(`\nAll ${results.length} file(s) are up to date.`);
		return ExitCode.OK;
	}
	report.info(
		written.length > 0
			? `\n${written.length} file(s) written, ${results.length - written.length} unchanged.`
			: `\nAll ${results.length} file(s) are up to date.`,
	);
	return ExitCode.OK;
}

function remember(
	cache: CacheState,
	path: string,
	request: string,
	etag: string | null,
	sha256: string,
): void {
	if (!etag) {
		delete cache.files[path];
		return;
	}
	cache.files[path] = { request, etag, sha256, pulledAt: new Date().toISOString() };
}
