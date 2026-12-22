/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export const PROJECT_ID = '47b1dffa-0341-4ad4-9721-03e21852d264';
export const OTHER_PROJECT_ID = '11111111-2222-4333-8444-555555555555';

export interface MockToken {
	projectId: string;
	scopes: string[];
	revoked?: boolean;
}

export interface RecordedRequest {
	method: string;
	url: string;
	headers: IncomingMessage['headers'];
	status: number;
}

/**
 * A small stand-in for the UISqueezy API: `GET /api/v1/access-token` and
 * `GET /api/v1/ui/variables/:projectId/export` with ETag/304 and the same error envelope.
 */
export class MockApi {
	readonly requests: RecordedRequest[] = [];
	readonly tokens = new Map<string, MockToken>([
		['uisq_pat_good', { projectId: PROJECT_ID, scopes: ['export:read'] }],
		['uisq_pat_mcponly', { projectId: PROJECT_ID, scopes: ['mcp:read'] }],
		['uisq_pat_other', { projectId: OTHER_PROJECT_ID, scopes: ['export:read'] }],
		['uisq_pat_revoked', { projectId: PROJECT_ID, scopes: ['export:read'], revoked: true }],
	]);
	/** Export body per format; `{modes}` is replaced with the modes parameter. */
	files: Record<string, string> = {
		css: ':root {\n\t--acme-blue: #00f;\n}\n',
		scss: '$acme-blue: #00f;\n',
		tailwind: '@theme inline {\n\t--color-blue: var(--acme-blue);\n}\n',
		ts: 'export const tokens = { blue: "#00f" } as const; // modes={modes}\n',
		js: 'export const tokens = { blue: "#00f" };\n',
		dts: 'export declare const tokens: { readonly blue: "#00f" };\n',
		dtcg: '{\n  "color": {}\n}\n',
		resolver: '{\n  "version": "2025.10"\n}\n',
		swift: 'import SwiftUI\npublic enum AcmeTokens {} // modes={modes}\n',
		kotlin: 'package {package}\nobject AcmeTokens\n',
	};
	/** Releases (`?version=`) and open branches (`?branch=`) of the project. */
	releases = ['1.2.0'];
	branches = ['dark-mode'];
	/** Responses to send before the normal handling (status codes, e.g. [503, 503]). */
	failures: Array<{ status: number; headers?: Record<string, string> }> = [];
	private server?: Server;

	get url(): string {
		return `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
	}

	async start(): Promise<this> {
		this.server = createServer((req, res) => {
			const send = (
				status: number,
				body: string | object,
				headers: Record<string, string> = {},
			) => {
				this.requests.push({ method: req.method!, url: req.url!, headers: req.headers, status });
				const text = typeof body === 'string' ? body : JSON.stringify(body);
				res.writeHead(status, {
					'content-type': typeof body === 'string' ? 'text/plain' : 'application/json',
					...headers,
				});
				res.end(status === 304 ? undefined : text);
			};
			const error = (status: number, code: string, message: string) =>
				send(status, { statusCode: status, data: { code, message }, message, success: false });

			const failure = this.failures.shift();
			if (failure) return error(failure.status, 'FAIL', `Injected ${failure.status}`);

			const url = new URL(req.url!, 'http://x');
			const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
			const token = bearer ? this.tokens.get(bearer) : undefined;
			if (!token || token.revoked) {
				return error(
					401,
					'INVALID_ACCESS_TOKEN',
					token ? 'This access token has been revoked' : 'Invalid access token',
				);
			}

			if (url.pathname === '/api/v1/access-token') {
				return send(200, {
					statusCode: 200,
					success: true,
					data: {
						token: {
							id: 'tok-1',
							name: 'ci',
							prefix: bearer!.slice(0, 13),
							scopes: token.scopes,
							createdAt: '2026-12-01T00:00:00.000Z',
							lastUsedAt: null,
						},
						project: { id: token.projectId, name: 'Acme', slug: 'acme' },
					},
				});
			}

			const match = /^\/api\/v1\/ui\/variables\/([^/]+)\/export$/.exec(url.pathname);
			if (!match) return error(404, 'NOT_FOUND', 'Cannot GET');
			if (token.projectId !== match[1]) {
				return error(403, 'TOKEN_PROJECT_MISMATCH', 'This access token belongs to another project');
			}
			if (!token.scopes.includes('export:read')) {
				return error(403, 'INSUFFICIENT_SCOPE', 'This access token lacks the export:read scope');
			}
			const format = url.searchParams.get('format') ?? '';
			const modes = url.searchParams.get('modes');
			if (modes?.includes('sepia')) {
				return error(
					400,
					'UNKNOWN_MODE',
					'Unknown mode(s): theme/sepia. Available modes: theme/default, theme/dark (format: axis/mode).',
				);
			}
			const template = this.files[format];
			if (template === undefined) return error(400, 'BAD_FORMAT', `Unknown format ${format}`);
			const version = url.searchParams.get('version');
			const branch = url.searchParams.get('branch');
			if (version && branch) {
				return error(
					400,
					'EXPORT_SOURCE_INVALID',
					'Export a release (version) or a branch, not both.',
				);
			}
			if (version && !this.releases.includes(version)) {
				return error(404, 'NOT_FOUND', `Release not found: ${version}`);
			}
			if (branch && branch !== 'main' && !this.branches.includes(branch)) {
				return error(404, 'BRANCH_NOT_FOUND', `Branch not found: ${branch}`);
			}
			const from = version
				? `/* release ${version} */\n`
				: branch
					? `/* branch ${branch} */\n`
					: '';
			const body =
				template
					.replace('{modes}', modes ?? 'all')
					.replace('{package}', url.searchParams.get('packageName') ?? 'design.tokens') +
				(url.searchParams.get('resetDefaults') === 'true' ? '/* reset */\n' : '') +
				from;
			const etag = `"${createHash('sha256').update(body).digest('base64url')}"`;
			if (req.headers['if-none-match'] === etag) return send(304, '', { etag });
			return send(200, body, { etag });
		});
		await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
		return this;
	}

	async stop(): Promise<void> {
		await new Promise((resolve) => this.server?.close(resolve));
	}

	exportRequests(): RecordedRequest[] {
		return this.requests.filter((r) => r.url.includes('/export'));
	}
}
