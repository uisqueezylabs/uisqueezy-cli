/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import {
	CONFIG_FILE_NAME,
	FORMATS,
	type Format,
	type Output,
	validateConfig,
} from '@uisqueezy/config';
import { type LoadedConfig, loadConfig } from '../config.js';
import { type GlobalOptions, type Io, Reporter } from '../context.js';
import { configError, ExitCode, type ExitCodeValue } from '../errors.js';
import { atomicWrite, readIfExists } from '../files.js';
import {
	DEFAULT_PATHS,
	FORMAT_HINTS,
	nameFromOutputs,
	newOutput,
	parseFormats,
	toPosix,
} from '../formats.js';
import { Prompter } from '../prompt.js';
import { pull } from './pull.js';

export interface AddOptions {
	yes: boolean;
	/** Formats from the command line (`add kotlin swift` or `add kotlin,swift`). */
	formats: string[];
	/** Output path; only with a single format. */
	path?: string;
	/** Pull right after adding, without asking. */
	pull: boolean;
}

/**
 * Adds outputs to an existing uisqueezy.config.json. Without formats it asks which of the
 * formats not in the config to add (terminal only). Paths default to the names the config
 * already uses. Nothing is downloaded unless `--pull` is given or the prompt says yes.
 */
export async function add(
	options: GlobalOptions,
	io: Io,
	flags: AddOptions,
	shared?: { prompt: Prompter },
): Promise<ExitCodeValue> {
	const report = new Reporter(io, options);
	const loaded = await loadConfig(io.cwd, options.config);
	const existing = loaded.config.outputs;
	const interactive = io.interactive && !flags.yes;

	let formats = parseFormats(flags.formats.length > 0 ? flags.formats.join(',') : undefined);
	if (flags.path && formats && formats.length !== 1) {
		throw configError('--path can only be used with a single format.', undefined, 'USAGE');
	}
	if (!formats && !interactive) {
		throw configError(
			'No format given.',
			`Run \`uisqueezy add <format>\`, e.g. \`uisqueezy add kotlin\`. Formats: ${FORMATS.join(', ')}.`,
			'USAGE',
		);
	}

	const prompt = interactive ? (shared?.prompt ?? new Prompter(io)) : null;
	if (prompt && !shared) prompt.intro('uisqueezy add');
	try {
		if (!formats) {
			const used = new Set(existing.map((o) => o.format));
			const available = FORMATS.filter((f) => !used.has(f));
			if (available.length === 0) {
				prompt!.outro('Every format is already in the config.');
				return ExitCode.OK;
			}
			prompt!.info(`In the config: ${existing.map((o) => o.format).join(', ')}`);
			formats = await prompt!.choose(
				'Which formats do you want to add?',
				available.map((f) => ({ value: f, label: f, hint: FORMAT_HINTS[f] })),
				[],
			);
		}

		const name = nameFromOutputs(existing);
		const added: Output[] = [];
		for (const format of formats) {
			let path = flags.path ?? DEFAULT_PATHS[format](name);
			if (prompt && !flags.path) path = await prompt.ask(`Where should ${format} go?`, path);
			path = toPosix(path, loaded.dir);
			if (!flags.path && existing.some((o) => o.format === format)) {
				throw configError(
					`${format} is already in the config.`,
					`To write it to a second file, pass a different --path. To change it, edit ${loaded.file}.`,
					'OUTPUT_EXISTS',
				);
			}
			const taken = [...existing, ...added].find((o) => o.path === path);
			if (taken) {
				throw configError(
					`${path} is already an output (${taken.format}).`,
					'Choose another path with --path.',
					'OUTPUT_EXISTS',
				);
			}
			added.push(newOutput(format, path));
		}

		await editOutputs(loaded, (outputs) => [...outputs, ...added]);
		report.result({ command: 'add', config: loaded.file, added });
		if (prompt) {
			prompt.success(
				`Added ${added.map((o) => `${o.format} (${o.path})`).join(', ')} to ${CONFIG_FILE_NAME}.`,
			);
		} else {
			for (const output of added) {
				report.info(`added    ${output.format.padEnd(9)} ${output.path}`);
			}
		}

		const pullNow =
			flags.pull || (prompt ? await prompt.confirm('Pull the files now?', true) : false);
		if (prompt) {
			if (pullNow) {
				const code = await pull(options, io, { check: false, prompt });
				if (code !== ExitCode.OK) return code;
				prompt.outro('Done.');
			} else {
				prompt.outro('Run `uisqueezy pull` to download the files.');
			}
			return ExitCode.OK;
		}
		report.info('');
		if (pullNow) return await pull(options, io, { check: false });
		report.info('Next: uisqueezy pull');
		return ExitCode.OK;
	} finally {
		if (!shared) prompt?.close();
	}
}

export interface RemoveOptions {
	/** Formats or output paths. */
	targets: string[];
}

/**
 * Removes outputs by format (`remove css`) or by path (`remove src/styles/acme.css`). The
 * files already written stay where they are.
 */
export async function remove(
	options: GlobalOptions,
	io: Io,
	{ targets }: RemoveOptions,
): Promise<ExitCodeValue> {
	const report = new Reporter(io, options);
	if (targets.length === 0) {
		throw configError(
			'Nothing to remove.',
			'Run `uisqueezy remove <format or path>`, e.g. `uisqueezy remove css`.',
			'USAGE',
		);
	}
	const loaded = await loadConfig(io.cwd, options.config);
	const outputs = loaded.config.outputs;

	const removed: Output[] = [];
	for (const target of targets) {
		const byPath = toPosix(target, loaded.dir);
		const matches = outputs.filter(
			(o) => o.path === byPath || o.format === (target.toLowerCase() as Format),
		);
		if (matches.length === 0) {
			throw configError(
				`No output matches "${target}".`,
				`Outputs: ${outputs.map((o) => `${o.format} (${o.path})`).join(', ')}.`,
				'NO_OUTPUT',
			);
		}
		if (matches.length > 1 && matches.every((o) => o.path !== byPath)) {
			throw configError(
				`${target} has ${matches.length} outputs.`,
				`Remove one by its path: ${matches.map((o) => o.path).join(', ')}.`,
				'AMBIGUOUS_OUTPUT',
			);
		}
		const match = matches.find((o) => o.path === byPath) ?? matches[0]!;
		if (!removed.includes(match)) removed.push(match);
	}
	if (removed.length === outputs.length) {
		throw configError(
			'A config needs at least one output.',
			'Add the new format first (`uisqueezy add <format>`), then remove this one.',
			'LAST_OUTPUT',
		);
	}

	await editOutputs(loaded, (list) => list.filter((o) => !removed.some((r) => r.path === o.path)));
	report.result({ command: 'remove', config: loaded.file, removed });
	for (const output of removed) {
		report.info(`removed  ${output.format.padEnd(9)} ${output.path}`);
	}
	report.info('');
	report.info('The files themselves were not deleted; delete them if you no longer need them.');
	return ExitCode.OK;
}

/**
 * Rewrites the `outputs` of the config file and keeps everything else in it as written
 * (key order, other fields, indentation).
 */
async function editOutputs(
	loaded: LoadedConfig,
	change: (outputs: Output[]) => Output[],
): Promise<void> {
	const text = (await readIfExists(loaded.file))?.toString('utf8') ?? '';
	const raw = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as {
		outputs: Output[];
	};
	raw.outputs = change(raw.outputs);
	const valid = validateConfig(raw);
	if (!valid.ok) {
		throw configError(
			valid.errors.map((e) => `${e.path}: ${e.message}`).join('\n'),
			undefined,
			'INVALID_CONFIG',
		);
	}
	const indent = /^[ \t]+(?=")/m.exec(text)?.[0] ?? '  ';
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const json = JSON.stringify(raw, null, indent).replace(/\n/g, eol);
	await atomicWrite(loaded.file, `${json}${eol}`);
}
