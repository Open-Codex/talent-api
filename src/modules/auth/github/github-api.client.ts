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

		let response: Response;

		try {
			response = await fetch(GITHUB_TOKEN_URL, {
				method: 'POST',
				headers: {
					Accept: 'application/json',
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({
					client_id: config.clientId,
					client_secret: config.clientSecret,
					code,
					redirect_uri: config.callbackUrl,
				}),
				signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
			});
		} catch {
			this.logger.error('GitHub token exchange request failed');
			throw new Error('GitHub token exchange failed');
		}

		if (!response.ok) {
			this.logger.error(
				`GitHub token exchange returned status ${response.status}`,
			);
			throw new Error('GitHub token exchange failed');
		}

		const raw: unknown = await response.json().catch(() => null);

		if (typeof raw !== 'object' || raw === null) {
			this.logger.error('GitHub token exchange returned an invalid payload');
			throw new Error('GitHub token exchange failed');
		}

		const body = raw as RawTokenResponse;

		if (
			body.error !== undefined ||
			typeof body.access_token !== 'string' ||
			body.access_token.length === 0
		) {
			const reason =
				typeof body.error === 'string' ? body.error : 'unknown_error';

			this.logger.error(`GitHub token exchange rejected: ${reason}`);
			throw new Error('GitHub token exchange failed');
		}

		return {
			accessToken: body.access_token,
			refreshToken:
				typeof body.refresh_token === 'string' ? body.refresh_token : undefined,
			expiresInSeconds:
				typeof body.expires_in === 'number' ? body.expires_in : undefined,
			refreshTokenExpiresInSeconds:
				typeof body.refresh_token_expires_in === 'number'
					? body.refresh_token_expires_in
					: undefined,
			scope: typeof body.scope === 'string' ? body.scope : undefined,
			tokenType:
				typeof body.token_type === 'string' ? body.token_type : undefined,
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
