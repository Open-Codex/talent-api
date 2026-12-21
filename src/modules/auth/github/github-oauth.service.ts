import {
	ConflictException,
	Injectable,
	Logger,
	NotFoundException,
	UnauthorizedException,
} from '@nestjs/common';
import { encryptToken } from 'src/common/crypto/token-cipher';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuthService } from '../auth.service';
import {
	GithubApiClient,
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

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';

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
			githubAccessToken: encryptToken(token.accessToken),
			githubRefreshToken: token.refreshToken
				? encryptToken(token.refreshToken)
				: null,
			githubTokenExpiresAt:
				token.expiresInSeconds !== undefined
					? new Date(now + token.expiresInSeconds * 1000)
					: null,
			githubLinkedAt: new Date(now),
		};

		try {
			await this.prisma.developer.update({
				where: { id: userId },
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
				select: { id: true, githubUsername: true },
			});

			if (!developer) {
				return loginError('not_linked');
			}

			if (developer.githubUsername !== githubUser.login) {
				await this.prisma.developer.updateMany({
					where: { id: developer.id },
					data: { githubUsername: githubUser.login },
				});
			}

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
