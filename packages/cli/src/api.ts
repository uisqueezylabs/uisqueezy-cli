/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import type { Format } from '@uisqueezy/config';
import { CliError, ExitCode } from './errors.js';
import { USER_AGENT } from './version.js';

export interface TokenInfo {
	token: {
		id: string;
		name: string;
		prefix: string;
		scopes: string[];
		createdAt: string;
		lastUsedAt: string | null;
	};
	project: { id: string; name: string; slug: string | null };
}

export interface ExportRequest {
	projectId: string;
	format: Format | 'dts';
	modes?: string[];
	resetDefaults?: boolean;
	/** kotlin only. */
	packageName?: string;
	/** A release instead of the current tokens. */
	version?: string;
	/** A branch slug instead of main. */
	branch?: string;
}

export interface ImportFile {
	/** Relative path with `/`, e.g. `core/base.json`: Tokens Studio sets are matched by it. */
	name: string;
	content: Buffer;
}

export interface ImportRequest {
	projectId: string;
	files: ImportFile[];
	dryRun: boolean;
	/** The branch slug the import writes to; a token can import into a branch only. */
	branch?: string;
}

export interface ImportIssue {
	code: string;
	message: string;
	path?: string;
	file?: string;
}

export interface ImportCounts {
	created: number;
	updated: number;
	unchanged: number;
}

/** `POST /api/v1/tokens/:projectId/import`: what was (or, on a dry run, would be) written. */
export interface ImportReport {
	dryRun: boolean;
	source: { kind: string; files: string[]; tokens: number };
	collections: { created: string[]; updated: string[] };
	variables: ImportCounts;
	styles: ImportCounts;
	skipped: ImportIssue[];
	warnings: ImportIssue[];
	changeSetId?: string | null;
}

export type ExportResponse =
	| { status: 200; body: Buffer; etag: string | null }
	| { status: 304; etag: string | null };

export interface ApiClientOptions {
	apiUrl: string;
	token: string;
	fetch?: typeof fetch;
	timeoutMs?: number;
	/** Waits before the retries of network errors and 5xx responses. */
	retryDelaysMs?: number[];
	/** A 429 is retried once when Retry-After is at most this long. */
	maxRetryAfterSeconds?: number;
	sleep?: (ms: number) => Promise<void>;
}

const TOKEN_HINT =
	'Create an access token under project settings → Access tokens (scope export:read) and set UISQUEEZY_TOKEN.';

const IMPORT_TOKEN_HINT =
	'Create a CLI token with "Can import into branches" (scope tokens:write) under the project’s Integrations → CLI and set UISQUEEZY_TOKEN.';

/** `https://api.uisqueezy.com`, `…/api` and `…/api/v1` all mean the same server. */
export function normalizeApiUrl(url: string): string {
	return url.replace(/\/+$/, '').replace(/\/api(\/v1)?$/, '');
}

export class ApiClient {
	readonly baseUrl: string;
	private readonly fetchImpl: typeof fetch;
	private readonly timeoutMs: number;
	private readonly retryDelaysMs: number[];
	private readonly maxRetryAfterSeconds: number;
	private readonly sleep: (ms: number) => Promise<void>;

	constructor(private readonly options: ApiClientOptions) {
		this.baseUrl = normalizeApiUrl(options.apiUrl);
		this.fetchImpl = options.fetch ?? fetch;
		this.timeoutMs = options.timeoutMs ?? 30_000;
		this.retryDelaysMs = options.retryDelaysMs ?? [500, 1500];
		this.maxRetryAfterSeconds = options.maxRetryAfterSeconds ?? 10;
		this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
	}

	exportUrl(request: ExportRequest): string {
		const query = new URLSearchParams({ format: request.format });
		if (request.modes?.length) query.set('modes', request.modes.join(','));
		if (request.resetDefaults) query.set('resetDefaults', 'true');
		if (request.packageName) query.set('packageName', request.packageName);
		if (request.version) query.set('version', request.version);
		if (request.branch) query.set('branch', request.branch);
		return `${this.baseUrl}/api/v1/ui/variables/${encodeURIComponent(request.projectId)}/export?${query}`;
	}

	/** `GET /api/v1/access-token`: the token's project and scopes. */
	async describeToken(): Promise<TokenInfo> {
		const response = await this.send(`${this.baseUrl}/api/v1/access-token`, {});
		if (!response.ok) throw await toError(response);
		const body = (await response.json()) as { data?: TokenInfo } & Partial<TokenInfo>;
		const info = body.data ?? (body as TokenInfo);
		if (!info?.project?.id) {
			throw new CliError(
				`Unexpected response from ${this.baseUrl}; is apiUrl a UISqueezy API?`,
				ExitCode.NETWORK,
			);
		}
		return info;
	}

	/**
	 * Sends token files to the import. A real import is sent once (a retry could write twice); a dry
	 * run writes nothing and is retried like a download.
	 */
	async importTokens(request: ImportRequest): Promise<ImportReport> {
		const query = new URLSearchParams();
		if (request.dryRun) query.set('dryRun', 'true');
		if (request.branch) query.set('branch', request.branch);
		const form = new FormData();
		for (const file of request.files) {
			form.append('files', new Blob([file.content], { type: 'application/json' }), file.name);
		}
		const url = `${this.baseUrl}/api/v1/tokens/${encodeURIComponent(request.projectId)}/import${query.size ? `?${query}` : ''}`;
		const response = await this.send(
			url,
			{ accept: 'application/json' },
			{ method: 'POST', body: form, retry: request.dryRun },
		);
		if (!response.ok) throw await toError(response, 'import');
		const body = (await response.json()) as { data?: ImportReport } & Partial<ImportReport>;
		const report = body.data ?? (body as ImportReport);
		if (!report?.variables || !report.source) {
			throw new CliError(
				`Unexpected response from ${this.baseUrl}; is apiUrl a UISqueezy API?`,
				ExitCode.NETWORK,
			);
		}
		return report;
	}

	/** Downloads an export; with `etag` the server answers 304 when the content is unchanged. */
	async export(url: string, etag?: string): Promise<ExportResponse> {
		const response = await this.send(url, etag ? { 'if-none-match': etag } : {});
		const responseEtag = response.headers.get('etag');
		if (response.status === 304) return { status: 304, etag: responseEtag ?? etag ?? null };
		if (!response.ok) throw await toError(response);
		return { status: 200, body: Buffer.from(await response.arrayBuffer()), etag: responseEtag };
	}

	private async send(
		url: string,
		headers: Record<string, string>,
		request: { method: string; body?: FormData; retry: boolean } = { method: 'GET', retry: true },
	): Promise<Response> {
		const init = {
			method: request.method,
			body: request.body,
			headers: {
				authorization: `Bearer ${this.options.token}`,
				'user-agent': USER_AGENT,
				accept: '*/*',
				...headers,
			},
		};
		let retriedRateLimit = false;
		for (let attempt = 0; ; attempt++) {
			const canRetry = request.retry && attempt < this.retryDelaysMs.length;
			let response: Response;
			try {
				response = await this.fetchImpl(url, {
					...init,
					signal: AbortSignal.timeout(this.timeoutMs),
				});
			} catch (error) {
				if (canRetry) {
					await this.sleep(this.retryDelaysMs[attempt]!);
					continue;
				}
				throw networkError(url, error);
			}
			if (response.status >= 500 && canRetry) {
				await response.body?.cancel();
				await this.sleep(this.retryDelaysMs[attempt]!);
				continue;
			}
			if (response.status === 429 && !retriedRateLimit) {
				const wait = Number(response.headers.get('retry-after'));
				if (Number.isFinite(wait) && wait >= 0 && wait <= this.maxRetryAfterSeconds) {
					retriedRateLimit = true;
					await response.body?.cancel();
					await this.sleep(wait * 1000);
					attempt--;
					continue;
				}
			}
			return response;
		}
	}
}

function networkError(url: string, error: unknown): CliError {
	const { host } = new URL(url);
	const cause = error as {
		name?: string;
		message?: string;
		cause?: { code?: string; message?: string };
	};
	const reason =
		cause?.name === 'TimeoutError'
			? 'the request timed out'
			: (cause?.cause?.code ?? cause?.cause?.message ?? cause?.message ?? String(error));
	return new CliError(
		`Could not reach ${host}: ${reason}`,
		ExitCode.NETWORK,
		'Check your network connection and apiUrl (--api-url, UISQUEEZY_API_URL).',
		'NETWORK',
	);
}

/** Maps an error response (`{ data: { code, message } }` envelope) to a CLI error and exit code. */
async function toError(response: Response, use: 'export' | 'import' = 'export'): Promise<CliError> {
	let code: string | undefined;
	let message: string | undefined;
	try {
		const body = (await response.json()) as {
			data?: { code?: string; message?: string };
			message?: string;
		};
		code = body?.data?.code;
		message = body?.data?.message ?? body?.message;
	} catch {
		// not JSON
	}
	const status = response.status;
	const text = message ?? `HTTP ${status}`;

	const tokenHint = use === 'import' ? IMPORT_TOKEN_HINT : TOKEN_HINT;
	if (status === 401) {
		return new CliError(
			`The access token was rejected: ${message ?? 'invalid or revoked token'}.`,
			ExitCode.AUTH,
			tokenHint,
			code ?? 'UNAUTHORIZED',
		);
	}
	if (status === 403) {
		const hint =
			code === 'INSUFFICIENT_SCOPE'
				? use === 'import'
					? IMPORT_TOKEN_HINT
					: 'Give the token the export:read scope (project settings → Access tokens) or create a new one.'
				: code === 'TOKEN_PROJECT_MISMATCH'
					? 'The token belongs to another project. Check projectId in uisqueezy.config.json (`uisqueezy status` shows the token’s project).'
					: code === 'TOKEN_BRANCH_REQUIRED'
						? 'A token imports into a branch only: pass --branch <slug>, then merge the branch with a change request. --dry-run previews against main.'
						: code === 'TOKEN_CREATOR_NO_ACCESS'
							? 'The person who created this token can no longer edit the project’s tokens; create a new token.'
							: tokenHint;
		return new CliError(text, ExitCode.AUTH, hint, code ?? 'FORBIDDEN');
	}
	if (status === 400 || status === 422) {
		const hint =
			code === 'UNKNOWN_MODE' || code === 'MODES_NOT_SUPPORTED'
				? 'Fix "modes" in uisqueezy.config.json.'
				: undefined;
		return new CliError(text, ExitCode.CONFIG, hint, code ?? 'BAD_REQUEST');
	}
	if (status === 404 && code === 'BRANCH_NOT_FOUND') {
		return new CliError(
			text,
			ExitCode.CONFIG,
			'Check the branch slug (--branch or "branch" in uisqueezy.config.json); open branches are listed on the project’s Branches page.',
			code,
		);
	}
	if (status === 409 && code === 'BRANCH_NOT_OPEN') {
		return new CliError(
			text,
			ExitCode.CONFIG,
			'The branch was merged or archived; create a new branch on the project’s Branches page.',
			code,
		);
	}
	if (status === 402) {
		return new CliError(
			text,
			ExitCode.AUTH,
			'The token’s creator has no credits left for an import; try again when the credits renew.',
			code ?? 'INSUFFICIENT_CREDITS',
		);
	}
	if (status === 409 && code === 'STORE_NOT_ENABLED') {
		return new CliError(
			text,
			ExitCode.CONFIG,
			'Releases and branches need a design tokens project; pull without --version and --branch.',
			code,
		);
	}
	if (status === 404) {
		return new CliError(
			`Not found (${new URL(response.url || 'http://x').pathname}): ${text}`,
			ExitCode.CONFIG,
			'Check projectId and apiUrl.',
			code ?? 'NOT_FOUND',
		);
	}
	if (status === 429) {
		const retry = response.headers.get('retry-after');
		return new CliError(
			text,
			ExitCode.NETWORK,
			retry ? `Try again in ${retry} seconds.` : 'Try again later.',
			code ?? 'RATE_LIMITED',
		);
	}
	return new CliError(
		status >= 500 ? `UISqueezy server error (HTTP ${status}): ${text}` : text,
		ExitCode.NETWORK,
		status >= 500 ? 'Try again later.' : undefined,
		code ?? `HTTP_${status}`,
	);
}
