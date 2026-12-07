/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

export async function readIfExists(file: string): Promise<Buffer | null> {
	try {
		return await readFile(file);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
		throw error;
	}
}

/**
 * Content hash that ignores line endings: a file checked out with CRLF (Git `core.autocrlf` on
 * Windows) is the same content as the LF file the server sends.
 */
export function contentHash(content: Buffer | string): string {
	const text = typeof content === 'string' ? content : content.toString('utf8');
	return createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
}

const RETRYABLE_RENAME = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * Writes via a temporary file in the same directory and a rename, so readers (dev servers,
 * watchers) never see a half-written file. On Windows the rename is retried briefly while another
 * process (antivirus, indexer, editor) holds the target open.
 */
export async function atomicWrite(file: string, data: Buffer | string): Promise<void> {
	const dir = dirname(file);
	await mkdir(dir, { recursive: true });
	const temp = join(dir, `.${basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
	await writeFile(temp, data);
	for (let attempt = 1; ; attempt++) {
		try {
			await rename(temp, file);
			return;
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code ?? '';
			if (attempt < 6 && RETRYABLE_RENAME.has(code)) {
				await new Promise((resolve) => setTimeout(resolve, 40 * attempt));
				continue;
			}
			await rm(temp, { force: true });
			throw error;
		}
	}
}
