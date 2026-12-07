/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import type { Io } from './context.js';
import { CliError, ExitCode } from './errors.js';

/** Line prompts on stdin/stdout; `secret` input is not echoed. One instance per command run. */
export class Prompter {
	private muted = false;
	private readonly rl;

	constructor(private readonly io: Io) {
		const output = new Writable({
			write: (chunk, _encoding, callback) => {
				if (!this.muted) io.stdout.write(chunk);
				callback();
			},
		});
		this.rl = createInterface({ input: io.stdin, output, terminal: io.interactive });
		this.rl.on('SIGINT', () => {
			this.close();
			io.stdout.write('\n');
			process.exit(130);
		});
	}

	async ask(question: string, fallback = ''): Promise<string> {
		const suffix = fallback ? ` (${fallback})` : '';
		const answer = await this.question(`${question}${suffix}: `);
		return answer.trim() || fallback;
	}

	async confirm(question: string, fallback: boolean): Promise<boolean> {
		const answer = (await this.question(`${question} ${fallback ? '[Y/n]' : '[y/N]'} `)).trim();
		if (!answer) return fallback;
		return /^y(es)?$/i.test(answer);
	}

	async secret(question: string): Promise<string> {
		this.io.stdout.write(question);
		this.muted = true;
		try {
			return (await this.question('')).trim();
		} finally {
			this.muted = false;
			this.io.stdout.write('\n');
		}
	}

	close(): void {
		this.rl.close();
	}

	private async question(text: string): Promise<string> {
		try {
			return await this.rl.question(text);
		} catch {
			throw new CliError(
				'Input ended before init finished.',
				ExitCode.CONFIG,
				undefined,
				'ABORTED',
			);
		}
	}
}
