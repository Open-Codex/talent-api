import {
	ConflictException,
	NotFoundException,
	ServiceUnavailableException,
	UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { UserRole } from '@prisma/client';
import { decryptToken, encryptToken } from 'src/common/crypto/token-cipher';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuthService } from '../auth.service';
import type {
	GithubTokenPayload,
	GithubUserProfile,
} from './github-api.client';
import {
	GithubApiClient,
	GithubTokenRefreshError,
	GithubUnauthorizedError,
} from './github-api.client';
import {
	GithubOAuthService,
	GithubReauthorizationRequiredError,
} from './github-oauth.service';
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
	githubAccessToken?: string | null;
	githubRefreshToken?: string | null;
	githubTokenExpiresAt?: Date | null;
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
	where: {
		id: string;
		OR?: Array<{ githubId: string | null }>;
		githubAccessToken?: string | null;
		githubRefreshToken?: string | null;
	};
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
		refreshAccessToken: jest.fn<Promise<GithubTokenPayload>, [string]>(),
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
		it('stores the immutable GitHub id and encrypted tokens with a conditional write', async () => {
			const now = 1_800_000_000_000;
			jest.spyOn(Date, 'now').mockReturnValue(now);
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce({ id: 'user-1', githubId: null });
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

			await service.linkAccount('user-1', githubUser, tokenPayload);

			expect(prismaMock.developer.updateMany).toHaveBeenCalledTimes(1);
			expect(prismaMock.developer.update).not.toHaveBeenCalled();
			const updateArgs = prismaMock.developer.updateMany.mock.calls[0][0];
			expect(updateArgs.where).toEqual({
				id: 'user-1',
				OR: [{ githubId: null }, { githubId: '12345' }],
			});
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
			expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
		});

		it('rejects linking a second GitHub account to the same developer', async () => {
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce({ id: 'user-1', githubId: '99999' });

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).rejects.toThrow(ConflictException);
			expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
		});

		it('is idempotent when relinking the same GitHub account', async () => {
			prismaMock.developer.findUnique
				.mockResolvedValueOnce({ id: 'user-1' })
				.mockResolvedValueOnce({ id: 'user-1', githubId: '12345' });
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).resolves.toBeUndefined();
			expect(prismaMock.developer.updateMany).toHaveBeenCalledTimes(1);
		});

		it('throws when the authenticated developer no longer exists', async () => {
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null);

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).rejects.toThrow(NotFoundException);
			expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
		});

		it('rejects with an already_linked conflict when another account wins the race', async () => {
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce({ id: 'user-1', githubId: null })
				.mockResolvedValueOnce({ id: 'user-1', githubId: '67890' });
			prismaMock.developer.updateMany.mockResolvedValue({ count: 0 });

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).rejects.toThrow(
				new ConflictException(
					'A different GitHub account is already linked to this developer',
				),
			);
			expect(prismaMock.developer.updateMany).toHaveBeenCalledTimes(1);
		});

		it('throws NotFound when the developer disappears before the conditional write', async () => {
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce({ id: 'user-1', githubId: null })
				.mockResolvedValueOnce(null);
			prismaMock.developer.updateMany.mockResolvedValue({ count: 0 });

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).rejects.toThrow(NotFoundException);
		});

		it('maps a concurrent unique constraint violation to github_taken', async () => {
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce({ id: 'user-1', githubId: null });
			prismaMock.developer.updateMany.mockRejectedValue({ code: 'P2002' });

			await expect(
				service.linkAccount('user-1', githubUser, tokenPayload),
			).rejects.toThrow(
				new ConflictException(
					'GitHub account is already linked to another developer',
				),
			);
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

	describe('stored token lifecycle', () => {
		function recordWithTokens(
			overrides: Partial<DeveloperRecord> = {},
		): DeveloperRecord {
			return {
				id: 'user-1',
				githubId: '12345',
				githubAccessToken: encryptToken('gho_access'),
				githubRefreshToken: encryptToken('ghr_refresh'),
				githubTokenExpiresAt: new Date(Date.now() + 3_600_000),
				...overrides,
			};
		}

		it('returns the stored access token without refreshing when it is not expiring', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(recordWithTokens());

			await expect(service.getValidAccessToken('user-1')).resolves.toBe(
				'gho_access',
			);
			expect(apiMock.refreshAccessToken).not.toHaveBeenCalled();
			expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
		});

		it('uses non-expiring tokens directly', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({ githubTokenExpiresAt: null }),
			);

			await expect(service.getValidAccessToken('user-1')).resolves.toBe(
				'gho_access',
			);
			expect(apiMock.refreshAccessToken).not.toHaveBeenCalled();
		});

		it('refreshes a token near expiry and persists the rotated encrypted pair', async () => {
			const oldRefreshCipher = encryptToken('ghr_refresh');
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({
					githubAccessToken: encryptToken('gho_old_access'),
					githubRefreshToken: oldRefreshCipher,
					githubTokenExpiresAt: new Date(Date.now() + 30_000),
				}),
			);
			apiMock.refreshAccessToken.mockResolvedValue({
				accessToken: 'gho_new_access',
				refreshToken: 'ghr_new_refresh',
				expiresInSeconds: 28800,
			});
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

			await expect(service.getValidAccessToken('user-1')).resolves.toBe(
				'gho_new_access',
			);
			expect(apiMock.refreshAccessToken).toHaveBeenCalledWith('ghr_refresh');

			const update = prismaMock.developer.updateMany.mock.calls[0][0];
			expect(update.where).toEqual({
				id: 'user-1',
				githubRefreshToken: oldRefreshCipher,
			});
			expect(update.data.githubAccessToken).not.toBe('gho_new_access');
			expect(decryptToken(String(update.data.githubAccessToken))).toBe(
				'gho_new_access',
			);
			expect(decryptToken(String(update.data.githubRefreshToken))).toBe(
				'ghr_new_refresh',
			);
			expect(update.data.githubTokenExpiresAt).toBeInstanceOf(Date);
			expect(
				(update.data.githubTokenExpiresAt as Date).getTime(),
			).toBeGreaterThan(Date.now());
		});

		it('clears stored tokens and requires reauthorization when refresh is rejected', async () => {
			const oldRefreshCipher = encryptToken('ghr_old_refresh');
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({
					githubAccessToken: encryptToken('gho_old_access'),
					githubRefreshToken: oldRefreshCipher,
					githubTokenExpiresAt: new Date(Date.now() - 1000),
				}),
			);
			apiMock.refreshAccessToken.mockRejectedValue(
				new GithubTokenRefreshError('bad_refresh_token'),
			);
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

			await expect(
				service.getValidAccessToken('user-1'),
			).rejects.toBeInstanceOf(GithubReauthorizationRequiredError);
			expect(prismaMock.developer.updateMany).toHaveBeenCalledWith({
				where: {
					id: 'user-1',
					githubRefreshToken: oldRefreshCipher,
				},
				data: {
					githubAccessToken: null,
					githubRefreshToken: null,
					githubTokenExpiresAt: null,
				},
			});
		});

		it('keeps stored tokens when refresh fails transiently', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({
					githubTokenExpiresAt: new Date(Date.now() - 1000),
				}),
			);
			apiMock.refreshAccessToken.mockRejectedValue(
				new GithubTokenRefreshError(),
			);

			await expect(
				service.getValidAccessToken('user-1'),
			).rejects.toBeInstanceOf(GithubTokenRefreshError);
			expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
		});

		it('reuses a concurrently rotated token when bad_refresh_token races a rotation', async () => {
			const oldRefreshCipher = encryptToken('ghr_old_refresh');
			const rotated = recordWithTokens({
				githubAccessToken: encryptToken('gho_rotated_access'),
				githubRefreshToken: encryptToken('ghr_rotated_refresh'),
				githubTokenExpiresAt: new Date(Date.now() + 3_600_000),
			});
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(
					recordWithTokens({
						githubAccessToken: encryptToken('gho_old_access'),
						githubRefreshToken: oldRefreshCipher,
						githubTokenExpiresAt: new Date(Date.now() - 1000),
					}),
				)
				.mockResolvedValueOnce(rotated);
			apiMock.refreshAccessToken.mockRejectedValue(
				new GithubTokenRefreshError('bad_refresh_token'),
			);

			await expect(service.getValidAccessToken('user-1')).resolves.toBe(
				'gho_rotated_access',
			);
			expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
		});

		it('uses a newer stored token when a conditional refresh write loses a race', async () => {
			const oldRefreshCipher = encryptToken('ghr_old_refresh');
			prismaMock.developer.findUnique
				.mockResolvedValueOnce(
					recordWithTokens({
						githubRefreshToken: oldRefreshCipher,
						githubTokenExpiresAt: new Date(Date.now() - 1000),
					}),
				)
				.mockResolvedValueOnce(
					recordWithTokens({
						githubAccessToken: encryptToken('gho_winner_access'),
						githubRefreshToken: encryptToken('ghr_winner_refresh'),
						githubTokenExpiresAt: new Date(Date.now() + 3_600_000),
					}),
				);
			apiMock.refreshAccessToken.mockResolvedValue({
				accessToken: 'gho_loser_access',
				refreshToken: 'ghr_loser_refresh',
				expiresInSeconds: 28800,
			});
			prismaMock.developer.updateMany.mockResolvedValue({ count: 0 });

			await expect(service.getValidAccessToken('user-1')).resolves.toBe(
				'gho_winner_access',
			);
		});

		it('uses a still-valid token within the margin when no refresh token is stored', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({
					githubRefreshToken: null,
					githubTokenExpiresAt: new Date(Date.now() + 30_000),
				}),
			);

			await expect(service.getValidAccessToken('user-1')).resolves.toBe(
				'gho_access',
			);
			expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
		});

		it('clears an expired token without refresh token and requires reauthorization', async () => {
			const oldAccessCipher = encryptToken('gho_old_access');
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({
					githubAccessToken: oldAccessCipher,
					githubRefreshToken: null,
					githubTokenExpiresAt: new Date(Date.now() - 1000),
				}),
			);
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

			await expect(
				service.getValidAccessToken('user-1'),
			).rejects.toBeInstanceOf(GithubReauthorizationRequiredError);
			expect(prismaMock.developer.updateMany).toHaveBeenCalledWith({
				where: {
					id: 'user-1',
					githubAccessToken: oldAccessCipher,
				},
				data: {
					githubAccessToken: null,
					githubRefreshToken: null,
					githubTokenExpiresAt: null,
				},
			});
		});

		it('coalesces concurrent refreshes for the same developer', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({
					githubTokenExpiresAt: new Date(Date.now() - 1000),
				}),
			);
			apiMock.refreshAccessToken.mockResolvedValue({
				accessToken: 'gho_new_access',
				refreshToken: 'ghr_new_refresh',
				expiresInSeconds: 28800,
			});
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

			const results = await Promise.all([
				service.getValidAccessToken('user-1'),
				service.getValidAccessToken('user-1'),
			]);

			expect(results).toEqual(['gho_new_access', 'gho_new_access']);
			expect(apiMock.refreshAccessToken).toHaveBeenCalledTimes(1);
			expect(prismaMock.developer.updateMany).toHaveBeenCalledTimes(1);
		});

		it('withGithubAccessToken retries once with a refreshed token after a 401', async () => {
			const oldRefreshCipher = encryptToken('ghr_refresh');
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({
					githubAccessToken: encryptToken('gho_old_access'),
					githubRefreshToken: oldRefreshCipher,
					githubTokenExpiresAt: null,
				}),
			);
			apiMock.refreshAccessToken.mockResolvedValue({
				accessToken: 'gho_new_access',
				refreshToken: 'ghr_new_refresh',
				expiresInSeconds: 28800,
			});
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });
			const request = jest
				.fn<Promise<string>, [string]>()
				.mockRejectedValueOnce(
					new GithubUnauthorizedError('GitHub user request failed'),
				)
				.mockResolvedValueOnce('profile');

			const result = await service.withGithubAccessToken('user-1', request);

			expect(result).toBe('profile');
			expect(request.mock.calls.map(([token]) => token)).toEqual([
				'gho_old_access',
				'gho_new_access',
			]);
			expect(apiMock.refreshAccessToken).toHaveBeenCalledWith('ghr_refresh');
		});

		it('withGithubAccessToken clears the failing token when the retry is still 401', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({
					githubAccessToken: encryptToken('gho_old_access'),
					githubTokenExpiresAt: null,
				}),
			);
			apiMock.refreshAccessToken.mockResolvedValue({
				accessToken: 'gho_new_access',
				refreshToken: 'ghr_new_refresh',
				expiresInSeconds: 28800,
			});
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });
			const request = jest
				.fn<Promise<string>, [string]>()
				.mockRejectedValue(
					new GithubUnauthorizedError('GitHub user request failed'),
				);

			await expect(
				service.withGithubAccessToken('user-1', request),
			).rejects.toBeInstanceOf(GithubReauthorizationRequiredError);

			const updates = prismaMock.developer.updateMany.mock.calls.map(
				([args]) => args,
			);
			expect(updates).toHaveLength(2);
			const newAccessCipher = String(updates[0].data.githubAccessToken);
			expect(updates[1]).toEqual({
				where: {
					id: 'user-1',
					githubAccessToken: newAccessCipher,
				},
				data: {
					githubAccessToken: null,
					githubRefreshToken: null,
					githubTokenExpiresAt: null,
				},
			});
		});

		it('withGithubAccessToken clears tokens when a 401 has no refresh token', async () => {
			const oldAccessCipher = encryptToken('gho_old_access');
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({
					githubAccessToken: oldAccessCipher,
					githubRefreshToken: null,
					githubTokenExpiresAt: null,
				}),
			);
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });
			const request = jest
				.fn<Promise<string>, [string]>()
				.mockRejectedValue(
					new GithubUnauthorizedError('GitHub user request failed'),
				);

			await expect(
				service.withGithubAccessToken('user-1', request),
			).rejects.toBeInstanceOf(GithubReauthorizationRequiredError);
			expect(prismaMock.developer.updateMany).toHaveBeenCalledWith({
				where: {
					id: 'user-1',
					githubAccessToken: oldAccessCipher,
				},
				data: {
					githubAccessToken: null,
					githubRefreshToken: null,
					githubTokenExpiresAt: null,
				},
			});
			expect(apiMock.refreshAccessToken).not.toHaveBeenCalled();
		});

		it('withGithubAccessToken propagates non-401 errors without refreshing or clearing', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(
				recordWithTokens({ githubTokenExpiresAt: null }),
			);
			const request = jest
				.fn<Promise<string>, [string]>()
				.mockRejectedValue(new Error('boom'));

			await expect(
				service.withGithubAccessToken('user-1', request),
			).rejects.toThrow('boom');
			expect(apiMock.refreshAccessToken).not.toHaveBeenCalled();
			expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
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
		it('redirects a linked login to the frontend with a one-time exchange code and refreshed tokens', async () => {
			const { state, nonce } = stateService.createState('login');
			apiMock.exchangeCode.mockResolvedValue(tokenPayload);
			apiMock.getUser.mockResolvedValue(githubUser);
			prismaMock.developer.findUnique.mockResolvedValue({
				id: 'user-1',
				email: 'ada@example.com',
				systemRole: 'USER',
				githubUsername: 'octocat',
			});
			prismaMock.developer.update.mockResolvedValue({});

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
			expect(prismaMock.developer.update).toHaveBeenCalledTimes(1);
			const update = prismaMock.developer.update.mock.calls[0][0];
			expect(update.where).toEqual({ id: 'user-1' });
			expect(update.data.githubUsername).toBe('octocat');
			expect(typeof update.data.githubAccessToken).toBe('string');
			expect(typeof update.data.githubRefreshToken).toBe('string');
			expect(update.data.githubTokenExpiresAt).toBeInstanceOf(Date);
			expect(decryptToken(String(update.data.githubAccessToken))).toBe(
				'gho_access',
			);
			expect(decryptToken(String(update.data.githubRefreshToken))).toBe(
				'ghr_refresh',
			);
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
			prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

			const result = await service.handleCallback({
				code: 'code-123',
				state,
				cookieNonce: nonce,
			});

			expect(result).toEqual({
				redirectUrl: `${FRONTEND_URL}/dashboard?github=linked`,
				clearStateCookie: true,
			});
			expect(prismaMock.developer.updateMany).toHaveBeenCalledTimes(1);
			expect(prismaMock.developer.update).not.toHaveBeenCalled();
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
