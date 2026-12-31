import { Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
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

const KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const FRONTEND_URL = 'https://frontend.test';

function jsonResponse(body: unknown, status = 200): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: jest.fn().mockResolvedValue(body),
	} as unknown as Response;
}

describe('GitHub token lifecycle client', () => {
	const originalEnv = { ...process.env };
	let client: GithubApiClient;
	let fetchMock: jest.Mock;

	beforeEach(() => {
		jest.restoreAllMocks();
		process.env.GITHUB_CLIENT_ID = 'client-id';
		process.env.GITHUB_CLIENT_SECRET = 'client-secret';
		process.env.GITHUB_CALLBACK_URL =
			'http://localhost:5000/api/v1/auth/github/callback';
		fetchMock = jest.fn();
		global.fetch = fetchMock;
		client = new GithubApiClient();
	});

	afterAll(() => {
		process.env = originalEnv;
	});

	it('S3/S4: refresh network, non-JSON and other GitHub errors keep their type and githubError without leaking secrets', async () => {
		const loggerSpy = jest
			.spyOn(Logger.prototype, 'error')
			.mockImplementation(() => undefined);
		fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
		const network = await client
			.refreshAccessToken('ghr_secret')
			.catch((error: unknown) => error);
		expect(network).toBeInstanceOf(GithubTokenRefreshError);
		expect((network as GithubTokenRefreshError).githubError).toBeUndefined();

		fetchMock.mockResolvedValueOnce({
			ok: false,
			status: 400,
			json: () => Promise.reject(new Error('not json')),
		});
		const nonJson = await client
			.refreshAccessToken('ghr_secret')
			.catch((error: unknown) => error);
		expect(nonJson).toBeInstanceOf(GithubTokenRefreshError);
		expect((nonJson as GithubTokenRefreshError).githubError).toBeUndefined();

		fetchMock.mockResolvedValueOnce(
			jsonResponse({ error: 'unsupported_grant_type' }),
		);
		const other = await client
			.refreshAccessToken('ghr_secret')
			.catch((error: unknown) => error);
		expect((other as GithubTokenRefreshError).githubError).toBe(
			'unsupported_grant_type',
		);

		const logged = loggerSpy.mock.calls
			.flat()
			.map((part) => String(part))
			.join(' ');
		expect(logged).not.toContain('ghr_secret');
		expect(logged).not.toContain('client-secret');
		loggerSpy.mockRestore();
	});

	it('S4: getUser non-401 failures stay plain errors; exchange failures stay exchange errors', async () => {
		fetchMock.mockResolvedValueOnce(jsonResponse({}, 500));
		const server = await client
			.getUser('gho_secret')
			.catch((error: unknown) => error);
		expect(server).toBeInstanceOf(Error);
		expect(server).not.toBeInstanceOf(GithubUnauthorizedError);

		fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'bad_code' }));
		const exchange = await client
			.exchangeCode('bad-code')
			.catch((error: unknown) => error);
		expect(exchange).toBeInstanceOf(Error);
		expect(exchange).not.toBeInstanceOf(GithubTokenRefreshError);
		expect((exchange as Error).message).toBe('GitHub token exchange failed');
	});
});

interface DeveloperRecord {
	id: string;
	githubId?: string | null;
	githubAccessToken?: string | null;
	githubRefreshToken?: string | null;
	githubTokenExpiresAt?: Date | null;
}

interface FindArgs {
	where: { id?: string; githubId?: string };
}

interface UpdateArgs {
	where: { id: string };
	data: Record<string, unknown>;
}

interface UpdateManyArgs {
	where: {
		id: string;
		githubAccessToken?: string | null;
		githubRefreshToken?: string | null;
	};
	data: Record<string, unknown>;
}

const githubUser: GithubUserProfile = {
	id: 12345,
	login: 'octocat',
	name: 'The Octocat',
	email: null,
	avatarUrl: 'https://avatars.githubusercontent.com/u/1',
};

describe('GitHub token lifecycle service', () => {
	let service: GithubOAuthService;
	let stateService: GithubOAuthStateService;

	const prismaMock = {
		developer: {
			findUnique: jest.fn<Promise<DeveloperRecord | null>, [FindArgs]>(),
			update: jest.fn<Promise<unknown>, [UpdateArgs]>(),
			updateMany: jest.fn<Promise<{ count: number }>, [UpdateManyArgs]>(),
		},
		githubOAuthNonce: {
			create: jest.fn<Promise<unknown>, [unknown]>(),
			deleteMany: jest.fn<Promise<{ count: number }>, [unknown]>(),
		},
	};
	const authMock = {
		issueTokenFor: jest.fn<{ access_token: string }, [unknown]>(),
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
		process.env.TOKEN_ENCRYPTION_KEY = KEY;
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

	function record(overrides: Partial<DeveloperRecord> = {}): DeveloperRecord {
		return {
			id: 'user-1',
			githubId: '12345',
			githubAccessToken: encryptToken('gho_access'),
			githubRefreshToken: encryptToken('ghr_refresh'),
			githubTokenExpiresAt: new Date(Date.now() + 3_600_000),
			...overrides,
		};
	}

	function rotated(
		access = 'gho_rotated',
		refresh = 'ghr_rotated',
	): GithubTokenPayload {
		return {
			accessToken: access,
			refreshToken: refresh,
			expiresInSeconds: 28_800,
		};
	}

	const tick = (): Promise<void> =>
		new Promise<void>((resolve) => setImmediate(resolve));

	it('S1: login stores null refresh/expiry when GitHub omits them and never leaks tokens', async () => {
		const { state, nonce } = stateService.createState('login');
		apiMock.exchangeCode.mockResolvedValue({ accessToken: 'gho_only' });
		apiMock.getUser.mockResolvedValue({ ...githubUser, login: 'renamed' });
		prismaMock.developer.findUnique.mockResolvedValue({ id: 'user-1' });
		prismaMock.developer.update.mockResolvedValue({});

		const result = await service.handleCallback({
			code: 'code-123',
			state,
			cookieNonce: nonce,
		});

		expect(result.redirectUrl).not.toContain('gho_only');
		expect(result.redirectUrl).not.toContain('code-123');
		const update = prismaMock.developer.update.mock.calls[0][0];
		expect(update.where).toEqual({ id: 'user-1' });
		expect(update.data).not.toHaveProperty('githubId');
		expect(update.data).not.toHaveProperty('githubLinkedAt');
		expect(update.data.githubUsername).toBe('renamed');
		expect(update.data.githubRefreshToken).toBeNull();
		expect(update.data.githubTokenExpiresAt).toBeNull();
		expect(decryptToken(String(update.data.githubAccessToken))).toBe(
			'gho_only',
		);
	});

	it('S1/S5: login DB failure redirects oauth_failed without throwing or logging tokens', async () => {
		const loggerSpy = jest
			.spyOn(Logger.prototype, 'error')
			.mockImplementation(() => undefined);
		const { state, nonce } = stateService.createState('login');
		apiMock.exchangeCode.mockResolvedValue({
			accessToken: 'gho_secret',
			refreshToken: 'ghr_secret',
			expiresInSeconds: 3600,
		});
		apiMock.getUser.mockResolvedValue(githubUser);
		prismaMock.developer.findUnique.mockResolvedValue({ id: 'user-1' });
		prismaMock.developer.update.mockRejectedValue(new Error('db down'));

		const result = await service.handleCallback({
			code: 'code-secret',
			state,
			cookieNonce: nonce,
		});

		expect(result.redirectUrl).toBe(
			`${FRONTEND_URL}/auth/github/callback?error=oauth_failed`,
		);
		const logged = loggerSpy.mock.calls
			.flat()
			.map((part) => String(part))
			.join(' ');
		expect(logged).not.toContain('gho_secret');
		expect(logged).not.toContain('ghr_secret');
		expect(logged).not.toContain('code-secret');
		loggerSpy.mockRestore();
	});

	it('S2: 60s boundary refreshes at exactly 60s but not at 60s+1ms', async () => {
		const now = 1_800_000_000_000;
		jest.spyOn(Date, 'now').mockReturnValue(now);
		prismaMock.developer.findUnique.mockResolvedValue(
			record({ githubTokenExpiresAt: new Date(now + 60_000) }),
		);
		apiMock.refreshAccessToken.mockResolvedValue(rotated());
		prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

		await expect(service.getValidAccessToken('user-1')).resolves.toBe(
			'gho_rotated',
		);
		expect(apiMock.refreshAccessToken).toHaveBeenCalledTimes(1);

		apiMock.refreshAccessToken.mockClear();
		prismaMock.developer.updateMany.mockClear();
		prismaMock.developer.findUnique.mockResolvedValue(
			record({ githubTokenExpiresAt: new Date(now + 60_001) }),
		);
		await expect(service.getValidAccessToken('user-1')).resolves.toBe(
			'gho_access',
		);
		expect(apiMock.refreshAccessToken).not.toHaveBeenCalled();
		expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
	});

	it('S3: non-bad_refresh_token GitHub errors and plain config errors propagate without clearing', async () => {
		prismaMock.developer.findUnique.mockResolvedValue(
			record({ githubTokenExpiresAt: new Date(Date.now() - 1) }),
		);
		const githubError = new GithubTokenRefreshError('unsupported_grant_type');
		apiMock.refreshAccessToken.mockRejectedValueOnce(githubError);
		await expect(service.getValidAccessToken('user-1')).rejects.toBe(
			githubError,
		);

		const configError = new Error('GitHub OAuth is not configured');
		apiMock.refreshAccessToken.mockRejectedValueOnce(configError);
		await expect(service.getValidAccessToken('user-1')).rejects.toBe(
			configError,
		);
		expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
	});

	it('S3: coalescing is scoped per developer', async () => {
		const first = record({
			id: 'user-1',
			githubRefreshToken: encryptToken('ghr_one'),
			githubTokenExpiresAt: new Date(Date.now() - 1),
		});
		const second = record({
			id: 'user-2',
			githubId: '99999',
			githubRefreshToken: encryptToken('ghr_two'),
			githubTokenExpiresAt: new Date(Date.now() - 1),
		});
		prismaMock.developer.findUnique.mockImplementation(({ where }) =>
			Promise.resolve(where.id === 'user-1' ? first : second),
		);
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		apiMock.refreshAccessToken.mockImplementation(async (refresh) => {
			await gate;
			return rotated(`access-${refresh}`, `refresh-${refresh}`);
		});
		prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });

		const one = service.getValidAccessToken('user-1');
		const two = service.getValidAccessToken('user-2');
		for (
			let i = 0;
			i < 50 && apiMock.refreshAccessToken.mock.calls.length < 2;
			i += 1
		) {
			await tick();
		}
		expect(apiMock.refreshAccessToken).toHaveBeenCalledTimes(2);
		release();
		await expect(Promise.all([one, two])).resolves.toEqual([
			'access-ghr_one',
			'access-ghr_two',
		]);
	});

	it('S4: 401 reuses a newer stored token without refreshing; retry non-401 propagates without clearing', async () => {
		prismaMock.developer.findUnique
			.mockResolvedValueOnce(
				record({
					githubAccessToken: encryptToken('gho_old'),
					githubTokenExpiresAt: null,
				}),
			)
			.mockResolvedValueOnce(
				record({
					githubAccessToken: encryptToken('gho_newer'),
					githubTokenExpiresAt: new Date(Date.now() + 3_600_000),
				}),
			);
		const newerRequest = jest
			.fn<Promise<string>, [string]>()
			.mockRejectedValueOnce(new GithubUnauthorizedError('unauthorized'))
			.mockResolvedValueOnce('ok');
		await expect(
			service.withGithubAccessToken('user-1', newerRequest),
		).resolves.toBe('ok');
		expect(apiMock.refreshAccessToken).not.toHaveBeenCalled();
		expect(newerRequest.mock.calls.map(([token]) => token)).toEqual([
			'gho_old',
			'gho_newer',
		]);

		prismaMock.developer.findUnique.mockReset();
		prismaMock.developer.findUnique.mockResolvedValue(
			record({
				githubAccessToken: encryptToken('gho_old'),
				githubTokenExpiresAt: null,
			}),
		);
		apiMock.refreshAccessToken.mockResolvedValue(rotated());
		prismaMock.developer.updateMany.mockClear();
		prismaMock.developer.updateMany.mockResolvedValue({ count: 1 });
		const thrown = new Error('GitHub 500');
		const retryRequest = jest
			.fn<Promise<string>, [string]>()
			.mockRejectedValueOnce(new GithubUnauthorizedError('unauthorized'))
			.mockRejectedValueOnce(thrown);
		await expect(
			service.withGithubAccessToken('user-1', retryRequest),
		).rejects.toBe(thrown);
		expect(prismaMock.developer.updateMany).toHaveBeenCalledTimes(1);
		expect(
			prismaMock.developer.updateMany.mock.calls[0][0].data.githubAccessToken,
		).not.toBeNull();
	});

	it('S4: missing link or tokens requires reauthorization before calling GitHub', async () => {
		prismaMock.developer.findUnique
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({
				id: 'user-1',
				githubId: null,
				githubAccessToken: encryptToken('gho_orphan'),
				githubRefreshToken: null,
				githubTokenExpiresAt: null,
			});
		const request = jest.fn<Promise<string>, [string]>();
		await expect(
			service.withGithubAccessToken('user-1', request),
		).rejects.toBeInstanceOf(GithubReauthorizationRequiredError);
		await expect(
			service.withGithubAccessToken('user-1', request),
		).rejects.toBeInstanceOf(GithubReauthorizationRequiredError);
		expect(request).not.toHaveBeenCalled();
		expect(prismaMock.developer.updateMany).not.toHaveBeenCalled();
	});
});
