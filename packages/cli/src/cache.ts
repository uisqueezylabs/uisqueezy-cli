/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { join } from 'node:path';
import { atomicWrite, readIfExists } from './files.js';

export const CACHE_DIR = '.uisqueezy';

export interface CacheEntry {
	/** Full request URL (API, project, format, options): a different request ignores the ETag. */
	request: string;
	etag: string;
	/** {@link contentHash} of the file as written. */
	sha256: string;
	pulledAt: string;
}

export interface CacheState {
	version: 1;
	/** Keyed by the file path relative to the config file, with `/` separators. */
	files: Record<string, CacheEntry>;
}

export const cacheFile = (configDir: string) => join(configDir, CACHE_DIR, 'cache', 'state.json');

/** A missing or unreadable cache is an empty cache: everything is downloaded again. */
export async function loadCache(configDir: string): Promise<CacheState> {
	try {
		const raw = await readIfExists(cacheFile(configDir));
		const parsed = raw ? JSON.parse(raw.toString('utf8')) : null;
		if (parsed?.version === 1 && parsed.files && typeof parsed.files === 'object') {
			return parsed as CacheState;
		}
	} catch {
		// fall through
	}
	return { version: 1, files: {} };
}

export async function saveCache(configDir: string, state: CacheState): Promise<void> {
	await atomicWrite(cacheFile(configDir), `${JSON.stringify(state, null, 2)}\n`);
}
