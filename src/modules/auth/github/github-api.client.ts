import { Injectable, Logger } from '@nestjs/common';
import { getGithubOAuthConfig } from './github-oauth.config';

export interface GithubTokenPayload {
	accessToken: string;
	refreshToken?: string;
	expiresInSeconds?: number;
	refreshTokenExpiresInSeconds?: number;
	scope?: string;
	tokenType?: string;
}

export interface GithubUserProfile {
	id: number;
	login: string;
	name: string | null;
	email: string | null;
	avatarUrl?: string;
}

export class GithubUnauthorizedError extends Error {
	constructor(message = 'GitHub request unauthorized') {
		super(message);
		this.name = 'GithubUnauthorizedError';
	}
}

export class GithubTokenRefreshError extends Error {
	readonly githubError: string | undefined;

	constructor(githubError?: string) {
		super('GitHub token refresh failed');
		this.name = 'GithubTokenRefreshError';
		this.githubError = githubError;
	}
}

const GITHUB_TIMEOUT_MS = 10_000;
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_URL = 'https://api.github.com/user';

interface RawTokenResponse {
	access_token?: unknown;
	refresh_token?: unknown;
	expires_in?: unknown;
	refresh_token_expires_in?: unknown;
	scope?: unknown;
	token_type?: unknown;
	error?: unknown;
}

interface RawUserResponse {
	id?: unknown;
	login?: unknown;
	name?: unknown;
	email?: unknown;
	avatar_url?: unknown;
}

/**
 * Minimal GitHub OAuth HTTP client. Tokens and authorization codes are never
 * logged; error messages are sanitized so the global exception filter cannot
 * echo credentials into server logs.
 */
@Injectable()
export class GithubApiClient {
	private readonly logger = new Logger(GithubApiClient.name);

	async exchangeCode(code: string): Promise<GithubTokenPayload> {
		const config = getGithubOAuthConfig();

		if (!config) {
			throw new Error('GitHub OAuth is not configured');
		}

		return this.requestAccessToken(
			{
				client_id: config.clientId,
				client_secret: config.clientSecret,
				code,
				redirect_uri: config.callbackUrl,
			},
			'exchange',
		);
	}

	async refreshAccessToken(refreshToken: string): Promise<GithubTokenPayload> {
		const config = getGithubOAuthConfig();

		if (!config) {
			throw new Error('GitHub OAuth is not configured');
		}

		return this.requestAccessToken(
			{
				client_id: config.clientId,
				client_secret: config.clientSecret,
				grant_type: 'refresh_token',
				refresh_token: refreshToken,
			},
			'refresh',
		);
	}

	private async requestAccessToken(
		body: Record<string, string>,
		flow: 'exchange' | 'refresh',
	): Promise<GithubTokenPayload> {
		const failure = (githubError?: string): Error =>
			flow === 'refresh'
				? new GithubTokenRefreshError(githubError)
				: new Error('GitHub token exchange failed');
		const label = flow === 'refresh' ? 'refresh' : 'exchange';

		let response: Response;

		try {
			response = await fetch(GITHUB_TOKEN_URL, {
				method: 'POST',
				headers: {
					Accept: 'application/json',
					'Content-Type': 'application/json',
				},
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
			});
		} catch {
			this.logger.error(`GitHub token ${label} request failed`);
			throw failure();
		}

		const raw: unknown = await response.json().catch(() => null);
		const rawBody =
			typeof raw === 'object' && raw !== null
				? (raw as RawTokenResponse)
				: null;
		const githubError =
			typeof rawBody?.error === 'string' ? rawBody.error : undefined;

		if (!response.ok) {
			this.logger.error(
				`GitHub token ${label} returned status ${response.status}`,
			);
			throw failure(githubError);
		}

		if (!rawBody) {
			this.logger.error(`GitHub token ${label} returned an invalid payload`);
			throw failure();
		}

		if (
			githubError !== undefined ||
			typeof rawBody.access_token !== 'string' ||
			rawBody.access_token.length === 0
		) {
			const reason = githubError ?? 'unknown_error';

			this.logger.error(`GitHub token ${label} rejected: ${reason}`);
			throw failure(githubError);
		}

		return {
			accessToken: rawBody.access_token,
			refreshToken:
				typeof rawBody.refresh_token === 'string'
					? rawBody.refresh_token
					: undefined,
			expiresInSeconds:
				typeof rawBody.expires_in === 'number' ? rawBody.expires_in : undefined,
			refreshTokenExpiresInSeconds:
				typeof rawBody.refresh_token_expires_in === 'number'
					? rawBody.refresh_token_expires_in
					: undefined,
			scope: typeof rawBody.scope === 'string' ? rawBody.scope : undefined,
			tokenType:
				typeof rawBody.token_type === 'string' ? rawBody.token_type : undefined,
		};
	}

	async getUser(accessToken: string): Promise<GithubUserProfile> {
		let response: Response;

		try {
			response = await fetch(GITHUB_USER_URL, {
				headers: {
					Authorization: `Bearer ${accessToken}`,
					Accept: 'application/vnd.github+json',
					'User-Agent': 'opencodex-talent-api',
					'X-GitHub-Api-Version': '2022-11-28',
				},
				signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
			});
		} catch {
			this.logger.error('GitHub user request failed');
			throw new Error('GitHub user request failed');
		}

		if (!response.ok) {
			this.logger.error(
				`GitHub user request returned status ${response.status}`,
			);
			if (response.status === 401) {
				throw new GithubUnauthorizedError('GitHub user request failed');
			}
			throw new Error('GitHub user request failed');
		}

		const raw: unknown = await response.json().catch(() => null);

		if (typeof raw !== 'object' || raw === null) {
			this.logger.error('GitHub user response was invalid');
			throw new Error('GitHub user request failed');
		}

		const body = raw as RawUserResponse;

		if (
			typeof body.id !== 'number' ||
			typeof body.login !== 'string' ||
			body.login.length === 0
		) {
			this.logger.error('GitHub user response was malformed');
			throw new Error('GitHub user request failed');
		}

		return {
			id: body.id,
			login: body.login,
			name: typeof body.name === 'string' ? body.name : null,
			email: typeof body.email === 'string' ? body.email : null,
			avatarUrl:
				typeof body.avatar_url === 'string' ? body.avatar_url : undefined,
		};
	}
}
