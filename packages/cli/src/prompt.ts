/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import type { Readable, Writable } from 'node:stream';
import * as clack from '@clack/prompts';
import pc from 'picocolors';
import type { Io } from './context.js';
import { CliError, ExitCode } from './errors.js';

export interface Choice<Value extends string> {
	value: Value;
	label?: string;
	hint?: string;
}

/**
 * Terminal prompts (Clack): arrow-key selection, hidden token input, spinners and a guide line
 * from `intro` to `outro`. Used only when stdin and stdout are a terminal; everything else
 * (CI, pipes, --yes) prints plain lines through the Reporter. One instance per command run.
 */
export class Prompter {
	private readonly common: { input: Readable; output: Writable; withGuide: boolean };

	/** `guide: false` for output outside an intro/outro frame (e.g. a plain `uisqueezy pull`). */
	constructor(io: Io, { guide = true }: { guide?: boolean } = {}) {
		this.common = {
			input: io.stdin as Readable,
			output: io.stdout as Writable,
			withGuide: guide,
		};
	}

	intro(title: string): void {
		clack.intro(pc.inverse(` ${title} `), this.common);
	}

	outro(message: string): void {
		clack.outro(message, this.common);
	}

	info(message: string): void {
		clack.log.info(message, this.common);
	}

	success(message: string): void {
		clack.log.success(message, this.common);
	}

	warn(message: string): void {
		clack.log.warn(message, this.common);
	}

	/** A line with its own coloured symbol, e.g. one file of a pull. */
	line(symbol: string, message: string): void {
		clack.log.message(message, { ...this.common, symbol });
	}

	note(message: string, title?: string): void {
		clack.note(message, title, this.common);
	}

	async ask(message: string, fallback = ''): Promise<string> {
		const answer = await clack.text({
			...this.common,
			message,
			placeholder: fallback || undefined,
			defaultValue: fallback,
		});
		return this.unwrap(answer).trim() || fallback;
	}

	async confirm(message: string, fallback: boolean): Promise<boolean> {
		return this.unwrap(await clack.confirm({ ...this.common, message, initialValue: fallback }));
	}

	async secret(message: string): Promise<string> {
		const answer = await clack.password({
			...this.common,
			message,
			validate: (value) => (value?.trim() ? undefined : 'Paste the token.'),
		});
		return this.unwrap(answer).trim();
	}

	async choose<Value extends string>(
		message: string,
		options: Choice<Value>[],
		initial: Value[],
	): Promise<Value[]> {
		const answer = await clack.multiselect<Value>({
			...this.common,
			message,
			options: options as clack.Option<Value>[],
			initialValues: initial,
			required: true,
		});
		return this.unwrap(answer);
	}

	/**
	 * Runs `work` with a spinner. It ends with `done(result)`, or with `failed` when `work` throws
	 * (the error itself is printed once, by the CLI's error handler).
	 */
	async spin<T>(
		message: string,
		work: () => Promise<T>,
		done: (result: T) => string,
		failed = 'Failed',
	): Promise<T> {
		const s = clack.spinner(this.common);
		s.start(message);
		try {
			const result = await work();
			s.stop(done(result));
			return result;
		} catch (error) {
			s.error(failed);
			throw error;
		}
	}

	close(): void {
		// Each Clack prompt releases stdin when it resolves; nothing stays open.
	}

	private unwrap<T>(value: T): Exclude<T, symbol> {
		if (clack.isCancel(value)) {
			clack.cancel('Cancelled.', this.common);
			throw new CliError('Cancelled.', ExitCode.CONFIG, undefined, 'ABORTED');
		}
		return value as Exclude<T, symbol>;
	}
}
