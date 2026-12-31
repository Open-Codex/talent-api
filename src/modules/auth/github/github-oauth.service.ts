import {
	ConflictException,
	Injectable,
	Logger,
	NotFoundException,
	UnauthorizedException,
} from '@nestjs/common';
import { decryptToken, encryptToken } from 'src/common/crypto/token-cipher';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuthService } from '../auth.service';
import {
	GithubApiClient,
	GithubTokenRefreshError,
	GithubUnauthorizedError,
	type GithubTokenPayload,
	type GithubUserProfile,
} from './github-api.client';
import {
	type GithubOAuthConfig,
	getGithubOAuthConfig,
	requireGithubOAuthConfig,
	resolveFrontendUrl,
} from './github-oauth.config';
import {
	GithubOAuthStatePayload,
	GithubOAuthStateService,
} from './github-oauth-state.service';

export interface GithubCallbackInput {
	code?: string;
	state?: string;
	error?: string;
	cookieNonce?: string;
}

export interface GithubCallbackResult {
	redirectUrl: string;
	clearStateCookie: boolean;
}

export class GithubReauthorizationRequiredError extends Error {
	constructor() {
		super('GitHub reauthorization is required');
		this.name = 'GithubReauthorizationRequiredError';
	}
}

interface StoredGithubTokens {
	githubId: string | null;
	githubAccessToken: string | null;
	githubRefreshToken: string | null;
	githubTokenExpiresAt: Date | null;
}

interface ResolvedGithubToken {
	accessToken: string;
	encryptedAccessToken: string;
}

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_REFRESH_MARGIN_MS = 60_000;

function buildAuthorizeUrl(config: GithubOAuthConfig, state: string): string {
	const params = new URLSearchParams({
		client_id: config.clientId,
		redirect_uri: config.callbackUrl,
		state,
	});

	return `${GITHUB_AUTHORIZE_URL}?${params.toString()}`;
}

function isUniqueConstraintError(error: unknown): boolean {
	return (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		(error as { code?: unknown }).code === 'P2002'
	);
}

@Injectable()
export class GithubOAuthService {
	private readonly logger = new Logger(GithubOAuthService.name);
	private readonly refreshInFlight = new Map<
		string,
		Promise<ResolvedGithubToken>
	>();

	constructor(
		private readonly prisma: PrismaService,
		private readonly authService: AuthService,
		private readonly stateService: GithubOAuthStateService,
		private readonly githubApiClient: GithubApiClient,
	) {}

	buildLoginRedirect(): { authorizeUrl: string; nonce: string } {
		const config = requireGithubOAuthConfig();
		const { state, nonce } = this.stateService.createState('login');

		return { authorizeUrl: buildAuthorizeUrl(config, state), nonce };
	}

	buildLinkRedirect(userId: string): { authorizeUrl: string; nonce: string } {
		const config = requireGithubOAuthConfig();
		const { state, nonce } = this.stateService.createState('link', userId);

		return { authorizeUrl: buildAuthorizeUrl(config, state), nonce };
	}

	async handleCallback(
		input: GithubCallbackInput,
	): Promise<GithubCallbackResult> {
		const frontendUrl = resolveFrontendUrl();
		const state = input.state
			? this.stateService.verifyState(input.state)
			: null;

		if (!state) {
			return {
				redirectUrl: `${frontendUrl}/auth/github/callback?error=invalid_state`,
				clearStateCookie: Boolean(input.cookieNonce),
			};
		}

		if (state.purpose === 'login') {
			return this.handleLoginCallback(input, state, frontendUrl);
		}

		return this.handleLinkCallback(input, state, frontendUrl);
	}

	async linkAccount(
		userId: string,
		githubUser: GithubUserProfile,
		token: GithubTokenPayload,
	): Promise<void> {
		const githubId = String(githubUser.id);
		const existing = await this.prisma.developer.findUnique({
			where: { githubId },
			select: { id: true },
		});

		if (existing && existing.id !== userId) {
			throw new ConflictException(
				'GitHub account is already linked to another developer',
			);
		}

		const current = await this.prisma.developer.findUnique({
			where: { id: userId },
			select: { id: true, githubId: true },
		});

		if (!current) {
			throw new NotFoundException('Developer not found');
		}

		if (current.githubId && current.githubId !== githubId) {
			throw new ConflictException(
				'A different GitHub account is already linked to this developer',
			);
		}

		const now = Date.now();
		const data = {
			githubId,
			githubUsername: githubUser.login,
			...this.buildTokenUpdate(token, now),
			githubLinkedAt: new Date(now),
		};

		let updated: { count: number };

		try {
			// Conditional write closes the check-then-act race: only an unlinked
			// developer or the same GitHub account can be updated.
			updated = await this.prisma.developer.updateMany({
				where: {
					id: userId,
					OR: [{ githubId: null }, { githubId }],
				},
				data,
			});
		} catch (error) {
			if (isUniqueConstraintError(error)) {
				throw new ConflictException(
					'GitHub account is already linked to another developer',
				);
			}

			throw error;
		}

		if (updated.count === 0) {
			const latest = await this.prisma.developer.findUnique({
				where: { id: userId },
				select: { id: true },
			});

			if (!latest) {
				throw new NotFoundException('Developer not found');
			}

			throw new ConflictException(
				'A different GitHub account is already linked to this developer',
			);
		}
	}

	async unlinkGithub(userId: string): Promise<{ message: string }> {
		await this.prisma.developer.updateMany({
			where: { id: userId },
			data: {
				githubId: null,
				githubUsername: null,
				githubAccessToken: null,
				githubRefreshToken: null,
				githubTokenExpiresAt: null,
				githubLinkedAt: null,
			},
		});

		return { message: 'GitHub account unlinked' };
	}

	async exchangeCode(code: string): Promise<{ access_token: string }> {
		const exchange = this.stateService.verifyExchangeCode(code);

		if (!exchange) {
			throw new UnauthorizedException(
				'Invalid or expired GitHub exchange code',
			);
		}

		const consumed = await this.consumeNonce(
			exchange.nonce,
			'exchange',
			exchange.expiresAt,
		);

		if (!consumed) {
			throw new UnauthorizedException(
				'Invalid or expired GitHub exchange code',
			);
		}

		const developer = await this.prisma.developer.findUnique({
			where: { id: exchange.userId },
			select: { id: true, email: true, systemRole: true },
		});

		if (!developer) {
			throw new UnauthorizedException(
				'Invalid or expired GitHub exchange code',
			);
		}

		return this.authService.issueTokenFor(developer);
	}

	/**
	 * Returns a decrypted GitHub access token ready to use, refreshing it
	 * when the stored expiry is within the refresh margin.
	 */
	async getValidAccessToken(developerId: string): Promise<string> {
		const resolved = await this.resolveStoredAccessToken(developerId);
		return resolved.accessToken;
	}

	/**
	 * Runs a GitHub API request with the developer's stored token. A 401
	 * triggers one forced refresh (or uses a newer stored token) and one
	 * retry; a persistent 401 clears only the token fields and requires the
	 * developer to sign in with GitHub again. Callers must throw
	 * `GithubUnauthorizedError` when GitHub responds 401.
	 */
	async withGithubAccessToken<T>(
		developerId: string,
		request: (accessToken: string) => Promise<T>,
	): Promise<T> {
		const first = await this.resolveStoredAccessToken(developerId);

		try {
			return await request(first.accessToken);
		} catch (error) {
			if (!(error instanceof GithubUnauthorizedError)) {
				throw error;
			}
		}

		const latest = await this.loadStoredTokens(developerId);

		if (!latest || !latest.githubId) {
			throw new GithubReauthorizationRequiredError();
		}

		let retry: ResolvedGithubToken;

		if (
			latest.githubAccessToken &&
			latest.githubAccessToken !== first.encryptedAccessToken &&
			!this.needsRefresh(latest.githubTokenExpiresAt)
		) {
			retry = {
				accessToken: decryptToken(latest.githubAccessToken),
				encryptedAccessToken: latest.githubAccessToken,
			};
		} else if (latest.githubRefreshToken) {
			retry = await this.refreshAccessToken(developerId, latest);
		} else {
			await this.clearStoredTokens(developerId, {
				accessToken: latest.githubAccessToken ?? first.encryptedAccessToken,
			});
			throw new GithubReauthorizationRequiredError();
		}

		try {
			return await request(retry.accessToken);
		} catch (error) {
			if (error instanceof GithubUnauthorizedError) {
				await this.clearStoredTokens(developerId, {
					accessToken: retry.encryptedAccessToken,
				});
				throw new GithubReauthorizationRequiredError();
			}

			throw error;
		}
	}

	/**
	 * Persists a consumed nonce so a signed state or exchange code can only be
	 * used once. Expired rows are pruned on each consume.
	 */
	private async consumeNonce(
		nonce: string,
		purpose: 'state' | 'exchange',
		expiresAt: Date,
	): Promise<boolean> {
		await this.prisma.githubOAuthNonce.deleteMany({
			where: { expiresAt: { lt: new Date() } },
		});

		try {
			await this.prisma.githubOAuthNonce.create({
				data: { nonce, purpose, expiresAt },
			});
			return true;
		} catch (error) {
			if (isUniqueConstraintError(error)) {
				return false;
			}

			throw error;
		}
	}

	private buildTokenUpdate(
		token: GithubTokenPayload,
		now = Date.now(),
	): {
		githubAccessToken: string;
		githubRefreshToken: string | null;
		githubTokenExpiresAt: Date | null;
	} {
		return {
			githubAccessToken: encryptToken(token.accessToken),
			githubRefreshToken: token.refreshToken
				? encryptToken(token.refreshToken)
				: null,
			githubTokenExpiresAt:
				token.expiresInSeconds !== undefined
					? new Date(now + token.expiresInSeconds * 1000)
					: null,
		};
	}

	private loadStoredTokens(
		developerId: string,
	): Promise<StoredGithubTokens | null> {
		return this.prisma.developer.findUnique({
			where: { id: developerId },
			select: {
				githubId: true,
				githubAccessToken: true,
				githubRefreshToken: true,
				githubTokenExpiresAt: true,
			},
		});
	}

	private needsRefresh(expiresAt: Date | null): boolean {
		return (
			expiresAt !== null &&
			expiresAt.getTime() <= Date.now() + GITHUB_TOKEN_REFRESH_MARGIN_MS
		);
	}

	private async resolveStoredAccessToken(
		developerId: string,
	): Promise<ResolvedGithubToken> {
		const stored = await this.loadStoredTokens(developerId);

		if (!stored || !stored.githubId || !stored.githubAccessToken) {
			throw new GithubReauthorizationRequiredError();
		}

		if (this.needsRefresh(stored.githubTokenExpiresAt)) {
			if (stored.githubRefreshToken) {
				return this.refreshAccessToken(developerId, stored);
			}

			if (
				stored.githubTokenExpiresAt &&
				stored.githubTokenExpiresAt.getTime() > Date.now()
			) {
				return {
					accessToken: decryptToken(stored.githubAccessToken),
					encryptedAccessToken: stored.githubAccessToken,
				};
			}

			await this.clearStoredTokens(developerId, {
				accessToken: stored.githubAccessToken,
			});
			throw new GithubReauthorizationRequiredError();
		}

		return {
			accessToken: decryptToken(stored.githubAccessToken),
			encryptedAccessToken: stored.githubAccessToken,
		};
	}

	private refreshAccessToken(
		developerId: string,
		stored: StoredGithubTokens,
	): Promise<ResolvedGithubToken> {
		const inFlight = this.refreshInFlight.get(developerId);

		if (inFlight) {
			return inFlight;
		}

		const promise = this.performRefresh(developerId, stored).finally(() => {
			this.refreshInFlight.delete(developerId);
		});
		this.refreshInFlight.set(developerId, promise);
		return promise;
	}

	private async performRefresh(
		developerId: string,
		stored: StoredGithubTokens,
	): Promise<ResolvedGithubToken> {
		const refreshTokenCipher = stored.githubRefreshToken;

		if (!stored.githubId || !refreshTokenCipher) {
			throw new GithubReauthorizationRequiredError();
		}

		const refreshToken = decryptToken(refreshTokenCipher);
		let refreshed: GithubTokenPayload;

		try {
			refreshed = await this.githubApiClient.refreshAccessToken(refreshToken);
		} catch (error) {
			if (
				error instanceof GithubTokenRefreshError &&
				error.githubError === 'bad_refresh_token'
			) {
				const latest = await this.loadStoredTokens(developerId);

				if (
					latest?.githubId &&
					latest.githubRefreshToken &&
					latest.githubRefreshToken !== refreshTokenCipher &&
					latest.githubAccessToken &&
					!this.needsRefresh(latest.githubTokenExpiresAt)
				) {
					return {
						accessToken: decryptToken(latest.githubAccessToken),
						encryptedAccessToken: latest.githubAccessToken,
					};
				}

				await this.clearStoredTokens(developerId, {
					refreshToken: refreshTokenCipher,
				});
				throw new GithubReauthorizationRequiredError();
			}

			throw error;
		}

		const update = this.buildTokenUpdate(refreshed);
		const result = await this.prisma.developer.updateMany({
			where: { id: developerId, githubRefreshToken: refreshTokenCipher },
			data: update,
		});

		if (result.count === 0) {
			const latest = await this.loadStoredTokens(developerId);

			if (
				latest?.githubId &&
				latest.githubAccessToken &&
				!this.needsRefresh(latest.githubTokenExpiresAt)
			) {
				return {
					accessToken: decryptToken(latest.githubAccessToken),
					encryptedAccessToken: latest.githubAccessToken,
				};
			}

			throw new GithubReauthorizationRequiredError();
		}

		return {
			accessToken: refreshed.accessToken,
			encryptedAccessToken: update.githubAccessToken,
		};
	}

	private async clearStoredTokens(
		developerId: string,
		expected: { accessToken?: string; refreshToken?: string },
	): Promise<void> {
		const where: {
			id: string;
			githubAccessToken?: string;
			githubRefreshToken?: string;
		} = { id: developerId };

		if (expected.accessToken !== undefined) {
			where.githubAccessToken = expected.accessToken;
		}

		if (expected.refreshToken !== undefined) {
			where.githubRefreshToken = expected.refreshToken;
		}

		if (
			where.githubAccessToken === undefined &&
			where.githubRefreshToken === undefined
		) {
			return;
		}

		await this.prisma.developer.updateMany({
			where,
			data: {
				githubAccessToken: null,
				githubRefreshToken: null,
				githubTokenExpiresAt: null,
			},
		});
	}

	private async handleLoginCallback(
		input: GithubCallbackInput,
		state: GithubOAuthStatePayload,
		frontendUrl: string,
	): Promise<GithubCallbackResult> {
		const loginError = (reason: string): GithubCallbackResult => ({
			redirectUrl: `${frontendUrl}/auth/github/callback?error=${reason}`,
			clearStateCookie: true,
		});

		if (!input.cookieNonce || input.cookieNonce !== state.nonce) {
			return loginError('invalid_state');
		}

		const consumed = await this.consumeNonce(
			state.nonce,
			'state',
			new Date(state.exp * 1000),
		);

		if (!consumed) {
			return loginError('invalid_state');
		}

		if (input.error === 'access_denied') {
			return loginError('access_denied');
		}

		if (input.error || !input.code) {
			return loginError('oauth_failed');
		}

		if (!getGithubOAuthConfig()) {
			return loginError('oauth_not_configured');
		}

		try {
			const token = await this.githubApiClient.exchangeCode(input.code);
			const githubUser = await this.githubApiClient.getUser(token.accessToken);
			const developer = await this.prisma.developer.findUnique({
				where: { githubId: String(githubUser.id) },
				select: { id: true },
			});

			if (!developer) {
				return loginError('not_linked');
			}

			await this.prisma.developer.update({
				where: { id: developer.id },
				data: {
					githubUsername: githubUser.login,
					...this.buildTokenUpdate(token),
				},
			});

			const exchangeCode = this.stateService.createExchangeCode(developer.id);

			return {
				redirectUrl: `${frontendUrl}/auth/github/callback#code=${encodeURIComponent(exchangeCode)}`,
				clearStateCookie: true,
			};
		} catch (error) {
			this.logger.error(
				'GitHub login callback failed',
				error instanceof Error ? error.stack : undefined,
			);
			return loginError('oauth_failed');
		}
	}

	private async handleLinkCallback(
		input: GithubCallbackInput,
		state: GithubOAuthStatePayload,
		frontendUrl: string,
	): Promise<GithubCallbackResult> {
		const linkError = (reason: string): GithubCallbackResult => ({
			redirectUrl: `${frontendUrl}/dashboard?github=error&reason=${reason}`,
			clearStateCookie: true,
		});

		if (!input.cookieNonce || input.cookieNonce !== state.nonce) {
			return linkError('invalid_state');
		}

		const consumed = await this.consumeNonce(
			state.nonce,
			'state',
			new Date(state.exp * 1000),
		);

		if (!consumed) {
			return linkError('invalid_state');
		}

		if (input.error === 'access_denied') {
			return linkError('access_denied');
		}

		if (input.error || !input.code) {
			return linkError('oauth_failed');
		}

		if (!getGithubOAuthConfig()) {
			return linkError('oauth_not_configured');
		}

		if (!state.sub) {
			return linkError('invalid_state');
		}

		try {
			const token = await this.githubApiClient.exchangeCode(input.code);
			const githubUser = await this.githubApiClient.getUser(token.accessToken);

			await this.linkAccount(state.sub, githubUser, token);

			return {
				redirectUrl: `${frontendUrl}/dashboard?github=linked`,
				clearStateCookie: true,
			};
		} catch (error) {
			if (error instanceof ConflictException) {
				const reason = error.message.includes('another developer')
					? 'github_taken'
					: 'already_linked';

				return linkError(reason);
			}

			this.logger.error(
				'GitHub link callback failed',
				error instanceof Error ? error.stack : undefined,
			);
			return linkError('oauth_failed');
		}
	}
}
