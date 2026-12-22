import {
	ConflictException,
	NotFoundException,
	ServiceUnavailableException,
	UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { UserRole } from '@prisma/client';
import { decryptToken } from 'src/common/crypto/token-cipher';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuthService } from '../auth.service';
import type {
	GithubTokenPayload,
	GithubUserProfile,
} from './github-api.client';
import { GithubApiClient } from './github-api.client';
import { GithubOAuthService } from './github-oauth.service';
import { GithubOAuthStateService } from './github-oauth-state.service';

const TEST_KEY_HEX =
	'0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const FRONTEND_URL = 'https://frontend.test';

interface DeveloperRecord {
	id: string;
	email?: string;
	systemRole?: UserRole;
	githubId?: string | null;
	githubUsername?: string | null;
}

interface DeveloperFindUniqueArgs {
	where: { githubId?: string; id?: string };
	select?: Record<string, boolean>;
}

interface DeveloperUpdateArgs {
	where: { id: string };
	data: Record<string, unknown>;
}

interface DeveloperUpdateManyArgs {
	where: { id: string };
	data: Record<string, unknown>;
}

interface GithubOAuthNonceCreateArgs {
	data: { nonce: string; purpose: string; expiresAt: Date };
}

interface GithubOAuthNonceDeleteManyArgs {
	where: { expiresAt: { lt: Date } };
}

const githubUser: GithubUserProfile = {
	id: 12345,
	login: 'octocat',
	name: 'The Octocat',
	email: null,
	avatarUrl: 'https://avatars.githubusercontent.com/u/1',
};

const tokenPayload: GithubTokenPayload = {
	accessToken: 'gho_access',
	refreshToken: 'ghr_refresh',
	expiresInSeconds: 28800,
};

describe('GithubOAuthService', () => {
	let service: GithubOAuthService;
	let stateService: GithubOAuthStateService;

	const prismaMock = {
		developer: {
			findUnique: jest.fn<
				Promise<DeveloperRecord | null>,
				[DeveloperFindUniqueArgs]
			>(),
			update: jest.fn<Promise<unknown>, [DeveloperUpdateArgs]>(),
			updateMany: jest.fn<
				Promise<{ count: number }>,
				[DeveloperUpdateManyArgs]
			>(),
			create: jest.fn(),
		},
		githubOAuthNonce: {
			create: jest.fn<Promise<unknown>, [GithubOAuthNonceCreateArgs]>(),
			deleteMany: jest.fn<
				Promise<{ count: number }>,
				[GithubOAuthNonceDeleteManyArgs]
			>(),
		},
	};

	const authMock = {
		issueTokenFor: jest.fn<
			{ access_token: string },
			[{ id: string; email: string; systemRole: UserRole }]
		>(),
	};

	const apiMock = {
		exchangeCode: jest.fn<Promise<GithubTokenPayload>, [string]>(),
		getUser: jest.fn<Promise<GithubUserProfile>, [string]>(),
	};

	const originalEnv = { ...process.env };

	beforeEach(async () => {
		jest.resetAllMocks();
		jest.restoreAllMocks();

		process.env.JWT_SECRET_KEY = 'test-jwt-secret';
		process.env.TOKEN_ENCRYPTION_KEY = TEST_KEY_HEX;
		process.env.GITHUB_CLIENT_ID = 'client-id';
		process.env.GITHUB_CLIENT_SECRET = 'client-secret';
		process.env.GITHUB_CALLBACK_URL =
			'http://localhost:5000/api/v1/auth/github/callback';
		process.env.FRONTEND_URL = FRONTEND_URL;

		prismaMock.githubOAuthNonce.deleteMany.mockResolvedValue({ count: 0 });
		prismaMock.githubOAuthNonce.create.mockResolvedValue({});

		stateService = new GithubOAuthStateService();

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				GithubOAuthService,
				{ provide: PrismaService, useValue: prismaMock },
				{ provide: AuthService, useValue: authMock },
				{ provide: GithubOAuthStateService, useValue: stateService },
				{ provide: GithubApiClient, useValue: apiMock },
			],
		}).compile();

		service = module.get<GithubOAuthService>(GithubOAuthService);
	});

	afterAll(() => {
		process.env = originalEnv;
	});

	describe('authorization URLs', () => {
		it('builds a login URL without OAuth scopes and a login state', () => {
			const { authorizeUrl, nonce } = service.buildLoginRedirect();
			const url = new URL(authorizeUrl);

			expect(`${url.origin}${url.pathname}`).toBe(
				'https://github.com/login/oauth/authorize',
			);
			expect(url.searchParams.get('client_id')).toBe('client-id');
			expect(url.searchParams.get('redirect_uri')).toBe(
				'http://localhost:5000/api/v1/auth/github/callback',
			);
			expect(url.searchParams.has('scope')).toBe(false);

			const state = stateService.verifyState(
				url.searchParams.get('state') ?? '',
			);
			expect(state).toMatchObject({ purpose: 'login', nonce });
		});

		it('builds a link URL with a state bound to the authenticated user and its cookie nonce', () => {
			const { authorizeUrl, nonce } = service.buildLinkRedirect('user-1');
			const url = new URL(authorizeUrl);
			const state = stateService.verifyState(
				url.searchParams.get('state') ?? '',
			);

			expect(state).toMatchObject({
				purpose: 'link',
				sub: 'user-1',
				nonce,
			});
		});

		it('fails closed when GitHub OAuth is not configured', () => {
			delete process.env.GITHUB_CLIENT_ID;

			expect(() => service.buildLinkRedirect('user-1')).toThrow(
				ServiceUnavailableException,
			);
		});
	});

	describe('linkAccount', () => {
		it('stores the immutable GitHub id and encrypted tokens', async () => {
			const now = 1_800_000_000_000;
			jest.spyOn(Date, 'now').mockReturnValue(now);
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce({ id: 'user-1', githubId: null });
			prismaMock.developer.update.mockResolvedValue({});

			await service.linkAccount('user-1', githubUser, tokenPayload);

			const updateArgs = prismaMock.developer.update.mock.calls[0][0];
			expect(updateArgs.where).toEqual({ id: 'user-1' });
			expect(updateArgs.data).toMatchObject({
				githubId: '12345',
				githubUsername: 'octocat',
				githubLinkedAt: new Date(now),
				githubTokenExpiresAt: new Date(now + 28800 * 1000),
			});
			const accessToken = String(updateArgs.data.githubAccessToken);
			const refreshToken = String(updateArgs.data.githubRefreshToken);
			expect(accessToken).not.toBe('gho_access');
			expect(refreshToken).not.toBe('ghr_refresh');
			expect(decryptToken(accessToken)).toBe('gho_access');
			expect(decryptToken(refreshToken)).toBe('ghr_refresh');
		});

		it('rejects a GitHub account already linked to another developer', async () => {
			prismaMock.developer.findUnique.mockResolvedValueOnce({
				id: 'other-user',
			});

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).rejects.toThrow(ConflictException);
			expect(prismaMock.developer.update).not.toHaveBeenCalled();
		});

		it('rejects linking a second GitHub account to the same developer', async () => {
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce({ id: 'user-1', githubId: '99999' });

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).rejects.toThrow(ConflictException);
			expect(prismaMock.developer.update).not.toHaveBeenCalled();
		});

		it('is idempotent when relinking the same GitHub account', async () => {
			prismaMock.developer.findUnique
				.mockResolvedValueOnce({ id: 'user-1' })
				.mockResolvedValueOnce({ id: 'user-1', githubId: '12345' });
			prismaMock.developer.update.mockResolvedValue({});

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).resolves.toBeUndefined();
			expect(prismaMock.developer.update).toHaveBeenCalledTimes(1);
		});

		it('throws when the authenticated developer no longer exists', async () => {
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null);

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).rejects.toThrow(NotFoundException);
		});
	});

	describe('unlinkGithub', () => {
		it('clears every GitHub link field', async () => {
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

			const result = await service.unlinkGithub('user-1');

			expect(prismaMock.developer.updateMany).toHaveBeenCalledWith({
				where: { id: 'user-1' },
				data: {
					githubId: null,
					githubUsername: null,
					githubAccessToken: null,
					githubRefreshToken: null,
					githubTokenExpiresAt: null,
					githubLinkedAt: null,
				},
			});
			expect(result).toEqual({ message: 'GitHub account unlinked' });
		});
	});

	describe('exchangeCode', () => {
		it('returns an app token for a valid exchange code and consumes its nonce', async () => {
			const code = stateService.createExchangeCode('user-1');
			prismaMock.developer.findUnique.mockResolvedValue({
				id: 'user-1',
				email: 'ada@example.com',
				systemRole: 'USER',
			});
			authMock.issueTokenFor.mockReturnValue({ access_token: 'app-jwt' });

			const result = await service.exchangeCode(code);

			const createArgs = prismaMock.githubOAuthNonce.create.mock.calls[0][0];
			expect(createArgs.data.purpose).toBe('exchange');
			expect(typeof createArgs.data.nonce).toBe('string');
			expect(createArgs.data.expiresAt).toBeInstanceOf(Date);
			expect(authMock.issueTokenFor).toHaveBeenCalledWith({
				id: 'user-1',
				email: 'ada@example.com',
				systemRole: 'USER',
			});
			expect(result).toEqual({ access_token: 'app-jwt' });
		});

		it('rejects invalid, replayed and deleted-developer codes', async () => {
			await expect(service.exchangeCode('bad-code')).rejects.toThrow(
				UnauthorizedException,
			);

			const code = stateService.createExchangeCode('user-1');
			prismaMock.githubOAuthNonce.create.mockRejectedValueOnce({
				code: 'P2002',
			});
			await expect(service.exchangeCode(code)).rejects.toThrow(
				UnauthorizedException,
			);
			expect(prismaMock.developer.findUnique).not.toHaveBeenCalled();

			const secondCode = stateService.createExchangeCode('user-1');
			prismaMock.developer.findUnique.mockResolvedValue(null);
			await expect(service.exchangeCode(secondCode)).rejects.toThrow(
				UnauthorizedException,
			);
		});
	});

	describe('handleCallback', () => {
		it('redirects a linked login to the frontend with a one-time exchange code', async () => {
			const { state, nonce } = stateService.createState('login');
			apiMock.exchangeCode.mockResolvedValue(tokenPayload);
			apiMock.getUser.mockResolvedValue(githubUser);
			prismaMock.developer.findUnique.mockResolvedValue({
				id: 'user-1',
				email: 'ada@example.com',
				systemRole: 'USER',
				githubUsername: 'octocat',
			});
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

			const result = await service.handleCallback({
				code: 'code-123',
				state,
				cookieNonce: nonce,
			});

			expect(result.clearStateCookie).toBe(true);
			expect(
				result.redirectUrl.startsWith(
					`${FRONTEND_URL}/auth/github/callback#code=`,
				),
			).toBe(true);
			const exchangeCode = decodeURIComponent(
				result.redirectUrl.split('#code=')[1],
			);
			expect(stateService.verifyExchangeCode(exchangeCode)).toMatchObject({
				userId: 'user-1',
			});
			expect(prismaMock.developer.create).not.toHaveBeenCalled();
		});

		it('redirects an unlinked GitHub login with not_linked and creates no account', async () => {
			const { state, nonce } = stateService.createState('login');
			apiMock.exchangeCode.mockResolvedValue(tokenPayload);
			apiMock.getUser.mockResolvedValue(githubUser);
			prismaMock.developer.findUnique.mockResolvedValue(null);

			const result = await service.handleCallback({
				code: 'code-123',
				state,
				cookieNonce: nonce,
			});

			expect(result).toEqual({
				redirectUrl: `${FRONTEND_URL}/auth/github/callback?error=not_linked`,
				clearStateCookie: true,
			});
			expect(prismaMock.developer.create).not.toHaveBeenCalled();
		});

		it('rejects a login state without the matching browser cookie nonce', async () => {
			const { state } = stateService.createState('login');

			const result = await service.handleCallback({
				code: 'code-123',
				state,
				cookieNonce: 'wrong-nonce',
			});

			expect(result.redirectUrl).toBe(
				`${FRONTEND_URL}/auth/github/callback?error=invalid_state`,
			);
			expect(apiMock.exchangeCode).not.toHaveBeenCalled();
			expect(prismaMock.githubOAuthNonce.create).not.toHaveBeenCalled();
		});

		it('rejects a replayed login state/cookie nonce', async () => {
			const { state, nonce } = stateService.createState('login');
			prismaMock.githubOAuthNonce.create.mockRejectedValueOnce({
				code: 'P2002',
			});

			const result = await service.handleCallback({
				code: 'code-123',
				state,
				cookieNonce: nonce,
			});

			expect(result.redirectUrl).toBe(
				`${FRONTEND_URL}/auth/github/callback?error=invalid_state`,
			);
			expect(apiMock.exchangeCode).not.toHaveBeenCalled();
		});

		it('maps a cancelled GitHub authorization to access_denied', async () => {
			const { state, nonce } = stateService.createState('login');

			const result = await service.handleCallback({
				state,
				error: 'access_denied',
				cookieNonce: nonce,
			});

			expect(result.redirectUrl).toBe(
				`${FRONTEND_URL}/auth/github/callback?error=access_denied`,
			);
			expect(apiMock.exchangeCode).not.toHaveBeenCalled();
		});

		it('links the account for a link state with its browser cookie nonce and redirects to the dashboard', async () => {
			const { state, nonce } = stateService.createState('link', 'user-1');
			apiMock.exchangeCode.mockResolvedValue(tokenPayload);
			apiMock.getUser.mockResolvedValue(githubUser);
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce({ id: 'user-1', githubId: null });
			prismaMock.developer.update.mockResolvedValue({});

			const result = await service.handleCallback({
				code: 'code-123',
				state,
				cookieNonce: nonce,
			});

			expect(result).toEqual({
				redirectUrl: `${FRONTEND_URL}/dashboard?github=linked`,
				clearStateCookie: true,
			});
			expect(prismaMock.developer.update).toHaveBeenCalledTimes(1);
		});

		it('rejects a link callback without the matching browser cookie nonce', async () => {
			const { state, nonce } = stateService.createState('link', 'user-1');

			const missing = await service.handleCallback({
				code: 'code-123',
				state,
			});
			const wrong = await service.handleCallback({
				code: 'code-123',
				state,
				cookieNonce: `${nonce}-wrong`,
			});

			for (const result of [missing, wrong]) {
				expect(result).toEqual({
					redirectUrl: `${FRONTEND_URL}/dashboard?github=error&reason=invalid_state`,
					clearStateCookie: true,
				});
			}
			expect(apiMock.exchangeCode).not.toHaveBeenCalled();
			expect(prismaMock.developer.update).not.toHaveBeenCalled();
			expect(prismaMock.githubOAuthNonce.create).not.toHaveBeenCalled();
		});

		it('maps link conflicts and GitHub failures to dashboard error reasons', async () => {
			const first = stateService.createState('link', 'user-1');
			const second = stateService.createState('link', 'user-1');
			apiMock.exchangeCode.mockResolvedValue(tokenPayload);
			apiMock.getUser.mockResolvedValue(githubUser);
			prismaMock.developer.findUnique.mockResolvedValueOnce({
				id: 'other-user',
			});

			const taken = await service.handleCallback({
				code: 'code',
				state: first.state,
				cookieNonce: first.nonce,
			});
			expect(taken.redirectUrl).toBe(
				`${FRONTEND_URL}/dashboard?github=error&reason=github_taken`,
			);

			apiMock.exchangeCode.mockRejectedValueOnce(new Error('GitHub down'));
			const failed = await service.handleCallback({
				code: 'code',
				state: second.state,
				cookieNonce: second.nonce,
			});
			expect(failed.redirectUrl).toBe(
				`${FRONTEND_URL}/dashboard?github=error&reason=oauth_failed`,
			);
		});

		it('redirects an invalid state to the frontend error page', async () => {
			const result = await service.handleCallback({ state: 'invalid' });

			expect(result).toEqual({
				redirectUrl: `${FRONTEND_URL}/auth/github/callback?error=invalid_state`,
				clearStateCookie: false,
			});
		});
	});
});
