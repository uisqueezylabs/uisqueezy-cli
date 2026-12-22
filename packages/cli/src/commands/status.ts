/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { ApiClient, type TokenInfo } from '../api.js';
import { loadCache } from '../cache.js';
import {
	describeSource,
	findConfig,
	type LoadedConfig,
	loadConfig,
	sourceOf,
	targetsOf,
} from '../config.js';
import { type GlobalOptions, type Io, Reporter, requireToken, resolveApiUrl } from '../context.js';
import { CliError, ExitCode, type ExitCodeValue } from '../errors.js';
import { contentHash, readIfExists } from '../files.js';

type LocalState = 'ok' | 'modified' | 'missing' | 'never-pulled';

/** Token, project and the state of every output file. Exits 3 when `pull` would fail on auth. */
export async function status(options: GlobalOptions, io: Io): Promise<ExitCodeValue> {
	const report = new Reporter(io, options);
	const configFile = await findConfig(io.cwd, options.config);
	const loaded: LoadedConfig | null = configFile ? await loadConfig(io.cwd, options.config) : null;
	const apiUrl = resolveApiUrl(options, io, loaded?.config.apiUrl);
	const client = new ApiClient({
		apiUrl,
		token: requireToken(options, io),
		fetch: io.fetch,
		sleep: io.sleep,
	});
	const info: TokenInfo = await client.describeToken();

	const problems: string[] = [];
	if (!info.token.scopes.includes('export:read')) {
		problems.push(
			'The token lacks the export:read scope, so `uisqueezy pull` will fail. Create a token with export:read.',
		);
	}
	if (loaded && loaded.config.projectId.toLowerCase() !== info.project.id.toLowerCase()) {
		problems.push(
			`The token belongs to project ${info.project.id}, but the config has projectId ${loaded.config.projectId}.`,
		);
	}

	const files = loaded ? await fileStates(loaded) : [];
	const source = loaded ? sourceOf(loaded.config) : null;
	report.result({
		apiUrl: client.baseUrl,
		config: loaded?.file ?? null,
		source: source ? { version: source.version ?? null, branch: source.branch ?? null } : null,
		token: info.token,
		project: info.project,
		files,
		problems,
	});

	report.info(`API      ${client.baseUrl}`);
	report.info(
		`Token    ${info.token.prefix}… "${info.token.name}" (${info.token.scopes.join(', ') || 'no scopes'})`,
	);
	report.info(
		`Project  ${info.project.name}${info.project.slug ? ` (${info.project.slug})` : ''} ${info.project.id}`,
	);
	report.info(`Config   ${loaded?.file ?? 'none — run `uisqueezy init`'}`);
	if (source) report.info(`Source   ${describeSource(source)}`);
	if (files.length > 0) {
		report.info('');
		const width = Math.max(...files.map((f) => f.path.length));
		for (const f of files) {
			const when = f.pulledAt ? `pulled ${f.pulledAt}` : '';
			report.info(
				`  ${f.path.padEnd(width)}  ${f.format.padEnd(8)}  ${describe(f.state)}  ${when}`.trimEnd(),
			);
		}
	}
	for (const problem of problems) report.problem(`\nwarning: ${problem}`);

	if (problems.length > 0) {
		if (report.json) return ExitCode.AUTH;
		throw new CliError(
			'The token cannot pull this project.',
			ExitCode.AUTH,
			undefined,
			'TOKEN_NOT_USABLE',
		);
	}
	return ExitCode.OK;
}

async function fileStates(loaded: LoadedConfig) {
	const cache = await loadCache(loaded.dir);
	return Promise.all(
		targetsOf(loaded).map(async (target) => {
			const local = await readIfExists(target.absolute);
			const cached = cache.files[target.path];
			const state: LocalState = !local
				? 'missing'
				: !cached
					? 'never-pulled'
					: cached.sha256 === contentHash(local)
						? 'ok'
						: 'modified';
			return {
				path: target.path,
				format: target.format,
				state,
				pulledAt: cached?.pulledAt ?? null,
				etag: cached?.etag ?? null,
			};
		}),
	);
}

function describe(state: LocalState): string {
	switch (state) {
		case 'ok':
			return 'ok          ';
		case 'modified':
			return 'edited      ';
		case 'missing':
			return 'missing     ';
		default:
			return 'never pulled';
	}
}
