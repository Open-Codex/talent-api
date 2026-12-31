import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { decryptToken } from 'src/common/crypto/token-cipher';
import { GithubUnauthorizedError } from 'src/modules/auth/github/github-api.client';
import {
	GithubOAuthService,
	GithubReauthorizationRequiredError,
} from 'src/modules/auth/github/github-oauth.service';
import { PrismaService } from 'src/prisma/prisma.service';

const FRONTEND_URL = 'http://localhost:3000';
const STATE_COOKIE = 'oct_github_oauth_state';

interface TokenResponse {
	access_token: string;
}

interface OwnProfileResponse {
	id: string;
	username: string;
	githubLinked: boolean;
	githubUsername: string | null;
}

function githubResponse(body: unknown, status = 200): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: () => Promise.resolve(body),
	} as unknown as Response;
}

function extractCookie(
	setCookie: string[] | string | undefined,
	name: string,
): string | undefined {
	const values = Array.isArray(setCookie)
		? setCookie
		: setCookie
			? [setCookie]
			: [];
	const match = values.find((value) => value.startsWith(`${name}=`));

	if (!match) {
		return undefined;
	}

	return match.split(';')[0].slice(name.length + 1);
}

async function waitForBlockedLinkUpdates(
	prisma: PrismaService,
	expected: number,
): Promise<void> {
	const deadline = Date.now() + 10_000;

	while (Date.now() < deadline) {
		const rows = await prisma.$queryRaw<Array<{ waiting: number }>>`
			SELECT count(*)::int AS waiting
			FROM pg_stat_activity
			WHERE datname = current_database()
				AND state = 'active'
				AND wait_event_type = 'Lock'
				AND query ILIKE 'UPDATE%'
				AND query ILIKE '%"Developer"%'
				AND query ILIKE '%"githubId"%'
		`;

		if ((rows[0]?.waiting ?? 0) >= expected) {
			return;
		}

		await new Promise<void>((resolve) => {
			setTimeout(resolve, 25);
		});
	}

	throw new Error('Timed out waiting for concurrent link updates');
}

describe('GitHub OAuth e2e (mocked GitHub provider)', () => {
	let app: NestExpressApplication;
	let prisma: PrismaService;
	let fetchSpy: jest.SpyInstance;
	let tokenBody: Record<string, unknown>;
	let tokenStatus: number;
	let userBody: Record<string, unknown>;
	let userStatus: number;
	let githubIdentitySequence = 0;

	const nextGithubIdentity = (): { id: number; login: string } => {
		githubIdentitySequence += 1;
		const id =
			800_000_000 + (Date.now() % 100_000) * 100 + githubIdentitySequence;

		return { id, login: `gh-e2e-${id}` };
	};

	const registerUser = async (): Promise<{
		token: string;
		username: string;
	}> => {
		const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
		const username = `gh-e2e-${suffix}`;
		const response = await request(app.getHttpServer())
			.post('/api/v1/auth/register')
			.send({
				email: `${username}@opencodex.test`,
				password: 'e2e-password',
				name: 'GitHub E2E User',
				username,
				seniority: 'MID',
				role: 'Full Stack Developer',
			})
			.expect(201);

		return {
			token: (response.body as TokenResponse).access_token,
			username,
		};
	};

	const startLink = async (
		token: string,
	): Promise<{
		authorizeUrl: string;
		state: string;
		cookie: string;
		setCookie: string;
	}> => {
		const response = await request(app.getHttpServer())
			.post('/api/v1/auth/github/link')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		const authorizeUrl = (response.body as { authorizeUrl: string })
			.authorizeUrl;
		const state = new URL(authorizeUrl).searchParams.get('state') ?? '';
		const setCookie = response.headers['set-cookie'] as unknown as
			string[] | string | undefined;
		const nonce = extractCookie(setCookie, STATE_COOKIE);
		const setCookieText = Array.isArray(setCookie)
			? setCookie.join('; ')
			: (setCookie ?? '');

		return {
			authorizeUrl,
			state,
			cookie: `${STATE_COOKIE}=${nonce ?? ''}`,
			setCookie: setCookieText,
		};
	};

	const startLogin = async (): Promise<{
		authorizeUrl: string;
		state: string;
		cookie: string;
	}> => {
		const response = await request(app.getHttpServer())
			.get('/api/v1/auth/github/login')
			.redirects(0)
			.expect(302);
		const authorizeUrl = response.headers.location;
		const state = new URL(authorizeUrl).searchParams.get('state') ?? '';
		const setCookie = response.headers['set-cookie'] as unknown as
			string[] | string | undefined;
		const nonce = extractCookie(setCookie, STATE_COOKIE);

		return {
			authorizeUrl,
			state,
			cookie: `${STATE_COOKIE}=${nonce ?? ''}`,
		};
	};

	const callback = (
		query: Record<string, string>,
		cookie?: string,
	): request.Test => {
		let test = request(app.getHttpServer())
			.get('/api/v1/auth/github/callback')
			.query(query)
			.redirects(0);

		if (cookie) {
			test = test.set('Cookie', cookie);
		}

		return test;
	};

	const linkIdentity = async (
		token: string,
		identity: { id: number; login: string },
	): Promise<void> => {
		userBody = { ...userBody, id: identity.id, login: identity.login };
		const { state, cookie } = await startLink(token);

		await callback({ code: 'link-code', state }, cookie).expect(302);
	};

	beforeAll(async () => {
		const moduleFixture: TestingModule = await Test.createTestingModule({
			imports: [AppModule],
		}).compile();

		app = moduleFixture.createNestApplication<NestExpressApplication>();
		configureApp(app);
		await app.init();
		prisma = app.get(PrismaService);
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(() => {
		tokenBody = {
			access_token: 'gho_test_access',
			token_type: 'bearer',
			scope: '',
			expires_in: 28800,
			refresh_token: 'ghr_test_refresh',
		};
		tokenStatus = 200;
		userBody = {
			id: 1,
			login: 'gh-e2e-default',
			name: 'GitHub E2E',
			email: null,
			avatar_url: 'https://avatars.githubusercontent.com/u/1',
		};
		userStatus = 200;

		fetchSpy = jest
			.spyOn(globalThis, 'fetch')
			.mockImplementation(
				(input: string | URL | Request): Promise<Response> => {
					const url =
						typeof input === 'string'
							? input
							: input instanceof URL
								? input.toString()
								: input.url;

					if (url === 'https://github.com/login/oauth/access_token') {
						return Promise.resolve(githubResponse(tokenBody, tokenStatus));
					}

					if (url === 'https://api.github.com/user') {
						return Promise.resolve(githubResponse(userBody, userStatus));
					}

					return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
				},
			);
	});

	afterEach(() => {
		fetchSpy.mockRestore();
	});

	it('requires authentication to start or unlink and requests no OAuth scopes', async () => {
		await request(app.getHttpServer())
			.post('/api/v1/auth/github/link')
			.expect(401);
		await request(app.getHttpServer())
			.delete('/api/v1/auth/github/link')
			.expect(401);

		const { token } = await registerUser();
		const { authorizeUrl, cookie, setCookie } = await startLink(token);
		const url = new URL(authorizeUrl);

		expect(`${url.origin}${url.pathname}`).toBe(
			'https://github.com/login/oauth/authorize',
		);
		expect(url.searchParams.get('client_id')).toBe('test-github-client-id');
		expect(url.searchParams.get('redirect_uri')).toBe(
			'http://localhost:5000/api/v1/auth/github/callback',
		);
		expect(url.searchParams.has('scope')).toBe(false);
		expect(cookie).not.toBe(`${STATE_COOKIE}=`);
		expect(setCookie).toMatch(/HttpOnly/i);
		expect(setCookie).toMatch(/SameSite=Lax/i);
		expect(setCookie).toMatch(/Path=\/api\/v1\/auth\/github/i);
		expect(setCookie).toMatch(/Max-Age=600/i);
	});

	it('links an existing account, encrypts tokens at rest and hides them from responses', async () => {
		const { token, username } = await registerUser();
		const identity = nextGithubIdentity();
		userBody = { ...userBody, id: identity.id, login: identity.login };
		const { state, cookie } = await startLink(token);

		const linkResponse = await callback(
			{
				code: 'link-code',
				state,
			},
			cookie,
		).expect(302);

		expect(linkResponse.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=linked`,
		);
		const linkSetCookie = linkResponse.headers['set-cookie'] as unknown as
			string[] | string | undefined;
		expect(JSON.stringify(linkSetCookie)).toContain(`${STATE_COOKIE}=;`);

		const meResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		const me = meResponse.body as OwnProfileResponse;

		expect(me.githubLinked).toBe(true);
		expect(me.githubUsername).toBe(identity.login);
		const serializedMe = JSON.stringify(me);
		expect(serializedMe).not.toContain('gho_test_access');
		expect(serializedMe).not.toContain('ghr_test_refresh');
		expect(serializedMe).not.toContain('githubId');
		expect(serializedMe).not.toContain('githubAccessToken');
		expect(serializedMe).not.toContain('githubRefreshToken');
		expect(serializedMe).not.toContain('passwordHash');

		const publicResponse = await request(app.getHttpServer())
			.get(`/api/v1/developer/${username}`)
			.expect(200);
		const serializedPublic = JSON.stringify(publicResponse.body);

		expect(serializedPublic).not.toContain('githubLinked');
		expect(serializedPublic).not.toContain('githubUsername');
		expect(serializedPublic).not.toContain('gho_test_access');

		const stored = await prisma.developer.findUnique({
			where: { id: me.id },
			select: {
				githubId: true,
				githubUsername: true,
				githubAccessToken: true,
				githubRefreshToken: true,
				githubTokenExpiresAt: true,
			},
		});

		expect(stored?.githubId).toBe(String(identity.id));
		expect(stored?.githubUsername).toBe(identity.login);
		expect(stored?.githubAccessToken).not.toBe('gho_test_access');
		expect(stored?.githubRefreshToken).not.toBe('ghr_test_refresh');
		expect(decryptToken(String(stored?.githubAccessToken))).toBe(
			'gho_test_access',
		);
		expect(decryptToken(String(stored?.githubRefreshToken))).toBe(
			'ghr_test_refresh',
		);
		expect(stored?.githubTokenExpiresAt).toBeInstanceOf(Date);
	});

	it('logs in a linked account through the state cookie and exchange code', async () => {
		const { token, username } = await registerUser();
		const identity = nextGithubIdentity();
		await linkIdentity(token, identity);

		const login = await startLogin();
		const loginUrl = new URL(login.authorizeUrl);
		expect(loginUrl.searchParams.has('scope')).toBe(false);
		expect(login.cookie).not.toBe(`${STATE_COOKIE}=`);

		const callbackResponse = await callback(
			{ code: 'login-code', state: login.state },
			login.cookie,
		).expect(302);
		const location = callbackResponse.headers.location;

		expect(
			location.startsWith(`${FRONTEND_URL}/auth/github/callback#code=`),
		).toBe(true);
		const setCookie = callbackResponse.headers['set-cookie'] as unknown as
			string[] | string | undefined;
		expect(JSON.stringify(setCookie)).toContain(`${STATE_COOKIE}=;`);

		const exchangeCode = decodeURIComponent(location.split('#code=')[1]);
		const exchangeResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/github/exchange')
			.send({ code: exchangeCode })
			.expect(200);
		const exchanged = exchangeResponse.body as TokenResponse;

		expect(Object.keys(exchanged)).toEqual(['access_token']);
		const meResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${exchanged.access_token}`)
			.expect(200);
		const me = meResponse.body as OwnProfileResponse;

		expect(me.username).toBe(username);
		expect(me.githubLinked).toBe(true);
	});

	it('persists refreshed encrypted tokens when a linked account signs in again', async () => {
		const { token } = await registerUser();
		const identity = nextGithubIdentity();
		tokenBody = {
			access_token: 'gho_link_access',
			token_type: 'bearer',
			scope: '',
			expires_in: 28800,
			refresh_token: 'ghr_link_refresh',
		};
		await linkIdentity(token, identity);

		const meResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		const developerId = (meResponse.body as OwnProfileResponse).id;

		tokenBody = {
			access_token: 'gho_login_access',
			token_type: 'bearer',
			scope: '',
			expires_in: 28800,
			refresh_token: 'ghr_login_refresh',
		};
		const login = await startLogin();
		const callbackResponse = await callback(
			{ code: 'login-code', state: login.state },
			login.cookie,
		).expect(302);

		expect(
			callbackResponse.headers.location.startsWith(
				`${FRONTEND_URL}/auth/github/callback#code=`,
			),
		).toBe(true);

		const stored = await prisma.developer.findUnique({
			where: { id: developerId },
			select: {
				githubAccessToken: true,
				githubRefreshToken: true,
				githubTokenExpiresAt: true,
			},
		});

		expect(decryptToken(String(stored?.githubAccessToken))).toBe(
			'gho_login_access',
		);
		expect(decryptToken(String(stored?.githubRefreshToken))).toBe(
			'ghr_login_refresh',
		);
		expect(stored?.githubTokenExpiresAt).toBeInstanceOf(Date);
		expect((stored?.githubTokenExpiresAt as Date).getTime()).toBeGreaterThan(
			Date.now(),
		);
	});

	it('refreshes expiring stored tokens and clears them when refresh is revoked', async () => {
		const { token } = await registerUser();
		const identity = nextGithubIdentity();
		tokenBody = {
			access_token: 'gho_initial_access',
			token_type: 'bearer',
			scope: '',
			expires_in: 28800,
			refresh_token: 'ghr_initial_refresh',
		};
		await linkIdentity(token, identity);

		const meResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		const developerId = (meResponse.body as OwnProfileResponse).id;

		await prisma.developer.update({
			where: { id: developerId },
			data: { githubTokenExpiresAt: new Date(Date.now() - 60_000) },
		});
		tokenBody = {
			access_token: 'gho_refreshed_access',
			token_type: 'bearer',
			scope: '',
			expires_in: 28800,
			refresh_token: 'ghr_refreshed_refresh',
		};
		fetchSpy.mockClear();

		const service = app.get(GithubOAuthService);
		await expect(service.getValidAccessToken(developerId)).resolves.toBe(
			'gho_refreshed_access',
		);

		const calls = fetchSpy.mock.calls as unknown as Array<
			[string, RequestInit | undefined]
		>;
		expect(calls.map(([url]) => url)).toEqual([
			'https://github.com/login/oauth/access_token',
		]);
		const refreshBody = calls[0][1]?.body;
		expect(typeof refreshBody).toBe('string');
		expect(JSON.parse(refreshBody as string)).toEqual({
			client_id: 'test-github-client-id',
			client_secret: 'test-github-client-secret',
			grant_type: 'refresh_token',
			refresh_token: 'ghr_initial_refresh',
		});

		const refreshed = await prisma.developer.findUnique({
			where: { id: developerId },
			select: {
				githubAccessToken: true,
				githubRefreshToken: true,
				githubTokenExpiresAt: true,
			},
		});
		expect(decryptToken(String(refreshed?.githubAccessToken))).toBe(
			'gho_refreshed_access',
		);
		expect(decryptToken(String(refreshed?.githubRefreshToken))).toBe(
			'ghr_refreshed_refresh',
		);
		expect((refreshed?.githubTokenExpiresAt as Date).getTime()).toBeGreaterThan(
			Date.now(),
		);

		await prisma.developer.update({
			where: { id: developerId },
			data: { githubTokenExpiresAt: new Date(Date.now() - 60_000) },
		});
		tokenBody = { error: 'bad_refresh_token' };

		await expect(
			service.getValidAccessToken(developerId),
		).rejects.toBeInstanceOf(GithubReauthorizationRequiredError);

		const revoked = await prisma.developer.findUnique({
			where: { id: developerId },
			select: {
				githubId: true,
				githubUsername: true,
				githubAccessToken: true,
				githubRefreshToken: true,
				githubTokenExpiresAt: true,
			},
		});
		expect(revoked).toEqual({
			githubId: String(identity.id),
			githubUsername: identity.login,
			githubAccessToken: null,
			githubRefreshToken: null,
			githubTokenExpiresAt: null,
		});
	});

	it('refreshes and retries once through withGithubAccessToken on a 401', async () => {
		const { token } = await registerUser();
		const identity = nextGithubIdentity();
		tokenBody = {
			access_token: 'gho_initial_access',
			token_type: 'bearer',
			scope: '',
			expires_in: 28800,
			refresh_token: 'ghr_initial_refresh',
		};
		await linkIdentity(token, identity);

		const meResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		const developerId = (meResponse.body as OwnProfileResponse).id;

		tokenBody = {
			access_token: 'gho_refreshed_access',
			token_type: 'bearer',
			scope: '',
			expires_in: 28800,
			refresh_token: 'ghr_refreshed_refresh',
		};
		const service = app.get(GithubOAuthService);
		const requestGithub = jest
			.fn<Promise<string>, [string]>()
			.mockRejectedValueOnce(
				new GithubUnauthorizedError('GitHub request unauthorized'),
			)
			.mockResolvedValueOnce('ok');

		await expect(
			service.withGithubAccessToken(developerId, requestGithub),
		).resolves.toBe('ok');
		expect(requestGithub.mock.calls.map(([value]) => value)).toEqual([
			'gho_initial_access',
			'gho_refreshed_access',
		]);

		const stored = await prisma.developer.findUnique({
			where: { id: developerId },
			select: { githubAccessToken: true },
		});
		expect(decryptToken(String(stored?.githubAccessToken))).toBe(
			'gho_refreshed_access',
		);
	});

	it('rejects an unlinked GitHub account without creating a developer', async () => {
		const identity = nextGithubIdentity();
		userBody = { ...userBody, id: identity.id, login: identity.login };
		const before = await prisma.developer.count();
		const login = await startLogin();

		const response = await callback(
			{ code: 'login-code', state: login.state },
			login.cookie,
		).expect(302);

		expect(response.headers.location).toBe(
			`${FRONTEND_URL}/auth/github/callback?error=not_linked`,
		);
		expect(await prisma.developer.count()).toBe(before);
	});

	it('rejects a login callback without the browser state cookie', async () => {
		const login = await startLogin();
		fetchSpy.mockClear();

		const response = await callback({
			code: 'login-code',
			state: login.state,
		}).expect(302);

		expect(response.headers.location).toBe(
			`${FRONTEND_URL}/auth/github/callback?error=invalid_state`,
		);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('maps denied authorization and provider failures to redirect errors', async () => {
		const login = await startLogin();
		const denied = await callback(
			{ error: 'access_denied', state: login.state },
			login.cookie,
		).expect(302);

		expect(denied.headers.location).toBe(
			`${FRONTEND_URL}/auth/github/callback?error=access_denied`,
		);

		const { token } = await registerUser();
		const { state, cookie } = await startLink(token);
		tokenStatus = 500;
		const failed = await callback({ code: 'bad-code', state }, cookie).expect(
			302,
		);

		expect(failed.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=error&reason=oauth_failed`,
		);

		const invalid = await callback({ state: 'tampered' }).expect(302);
		expect(invalid.headers.location).toBe(
			`${FRONTEND_URL}/auth/github/callback?error=invalid_state`,
		);
	});

	it('rejects conflicts when the GitHub account or the developer is already linked', async () => {
		const first = await registerUser();
		const second = await registerUser();
		const identity = nextGithubIdentity();
		await linkIdentity(first.token, identity);

		userBody = { ...userBody, id: identity.id, login: identity.login };
		const secondState = await startLink(second.token);
		const taken = await callback(
			{
				code: 'link-code',
				state: secondState.state,
			},
			secondState.cookie,
		).expect(302);

		expect(taken.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=error&reason=github_taken`,
		);
		const secondMe = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${second.token}`)
			.expect(200);
		expect((secondMe.body as OwnProfileResponse).githubLinked).toBe(false);

		const otherIdentity = nextGithubIdentity();
		userBody = {
			...userBody,
			id: otherIdentity.id,
			login: otherIdentity.login,
		};
		const firstState = await startLink(first.token);
		const alreadyLinked = await callback(
			{
				code: 'link-code',
				state: firstState.state,
			},
			firstState.cookie,
		).expect(302);

		expect(alreadyLinked.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=error&reason=already_linked`,
		);
	});

	it('keeps only one link when two callbacks race with different GitHub accounts', async () => {
		const { username } = await registerUser();
		const user = await prisma.developer.findUnique({
			where: { username },
			select: { id: true },
		});

		if (!user) {
			throw new Error('Expected registered developer');
		}

		const service = app.get(GithubOAuthService);
		const firstFlow = service.buildLinkRedirect(user.id);
		const secondFlow = service.buildLinkRedirect(user.id);
		const firstState =
			new URL(firstFlow.authorizeUrl).searchParams.get('state') ?? '';
		const secondState =
			new URL(secondFlow.authorizeUrl).searchParams.get('state') ?? '';
		const identityA = nextGithubIdentity();
		const identityB = nextGithubIdentity();
		const entries = [
			{
				code: 'link-race-a',
				state: firstState,
				nonce: firstFlow.nonce,
				identity: identityA,
				access: 'gho_link_race_a',
				refresh: 'ghr_link_race_a',
			},
			{
				code: 'link-race-b',
				state: secondState,
				nonce: secondFlow.nonce,
				identity: identityB,
				access: 'gho_link_race_b',
				refresh: 'ghr_link_race_b',
			},
		];
		const byCode = new Map(entries.map((entry) => [entry.code, entry]));
		const byAccess = new Map(entries.map((entry) => [entry.access, entry]));

		fetchSpy.mockImplementation(
			(
				input: string | URL | Request,
				init?: RequestInit,
			): Promise<Response> => {
				const url =
					typeof input === 'string'
						? input
						: input instanceof URL
							? input.toString()
							: input.url;

				if (url === 'https://github.com/login/oauth/access_token') {
					const rawBody = typeof init?.body === 'string' ? init.body : '{}';
					const body = JSON.parse(rawBody) as {
						code?: string;
					};
					const entry = byCode.get(body.code ?? '');

					if (!entry) {
						return Promise.reject(
							new Error(`Unexpected OAuth code: ${String(body.code)}`),
						);
					}

					return Promise.resolve(
						githubResponse({
							access_token: entry.access,
							token_type: 'bearer',
							scope: '',
							expires_in: 28800,
							refresh_token: entry.refresh,
						}),
					);
				}

				if (url === 'https://api.github.com/user') {
					const headers = (init?.headers ?? {}) as Record<string, string>;
					const access = (headers.Authorization ?? '').replace(/^Bearer /, '');
					const entry = byAccess.get(access);

					if (!entry) {
						return Promise.reject(new Error('Unexpected GitHub access token'));
					}

					return Promise.resolve(
						githubResponse({
							id: entry.identity.id,
							login: entry.identity.login,
							name: 'GitHub E2E Race',
							email: null,
							avatar_url: 'https://avatars.githubusercontent.com/u/1',
						}),
					);
				}

				return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
			},
		);

		let releaseLock: () => void = () => undefined;
		const lockReleased = new Promise<void>((resolve) => {
			releaseLock = resolve;
		});
		let markLocked: () => void = () => undefined;
		const lockHeld = new Promise<void>((resolve) => {
			markLocked = resolve;
		});
		const lockTransaction = prisma.$transaction(
			async (tx) => {
				await tx.$queryRaw`SELECT id FROM "Developer" WHERE id = ${user.id} FOR UPDATE`;
				markLocked();
				await lockReleased;
			},
			{ timeout: 20_000, maxWait: 5_000 },
		);

		await lockHeld;
		const pending = Promise.all(
			entries.map((entry) =>
				service.handleCallback({
					code: entry.code,
					state: entry.state,
					cookieNonce: entry.nonce,
				}),
			),
		);

		try {
			await waitForBlockedLinkUpdates(prisma, 2);
		} finally {
			releaseLock();
			await lockTransaction;
		}

		const results = await pending;
		const linked = results.filter(
			(result) =>
				result.redirectUrl === `${FRONTEND_URL}/dashboard?github=linked`,
		);
		const conflicts = results.filter(
			(result) =>
				result.redirectUrl ===
				`${FRONTEND_URL}/dashboard?github=error&reason=already_linked`,
		);

		expect(linked).toHaveLength(1);
		expect(conflicts).toHaveLength(1);

		const stored = await prisma.developer.findUnique({
			where: { id: user.id },
			select: {
				githubId: true,
				githubUsername: true,
				githubAccessToken: true,
				githubRefreshToken: true,
			},
		});
		const winner = entries.find(
			(entry) => String(entry.identity.id) === stored?.githubId,
		);

		if (!winner || !stored) {
			throw new Error('Expected exactly one linked GitHub identity');
		}

		expect(stored.githubUsername).toBe(winner.identity.login);
		expect(decryptToken(String(stored.githubAccessToken))).toBe(winner.access);
		expect(decryptToken(String(stored.githubRefreshToken))).toBe(
			winner.refresh,
		);
	}, 30_000);

	it('unlinks the account, clears stored fields and disables GitHub login', async () => {
		const { token } = await registerUser();
		const identity = nextGithubIdentity();
		await linkIdentity(token, identity);

		const meBefore = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		const meId = (meBefore.body as OwnProfileResponse).id;

		await request(app.getHttpServer())
			.delete('/api/v1/auth/github/link')
			.set('Authorization', `Bearer ${token}`)
			.expect(200, { message: 'GitHub account unlinked' });

		const meAfter = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		expect((meAfter.body as OwnProfileResponse).githubLinked).toBe(false);
		expect((meAfter.body as OwnProfileResponse).githubUsername).toBeNull();

		const stored = await prisma.developer.findUnique({
			where: { id: meId },
			select: {
				githubId: true,
				githubUsername: true,
				githubAccessToken: true,
				githubRefreshToken: true,
				githubTokenExpiresAt: true,
				githubLinkedAt: true,
			},
		});
		expect(stored).toEqual({
			githubId: null,
			githubUsername: null,
			githubAccessToken: null,
			githubRefreshToken: null,
			githubTokenExpiresAt: null,
			githubLinkedAt: null,
		});

		userBody = { ...userBody, id: identity.id, login: identity.login };
		const login = await startLogin();
		const response = await callback(
			{ code: 'login-code', state: login.state },
			login.cookie,
		).expect(302);
		expect(response.headers.location).toBe(
			`${FRONTEND_URL}/auth/github/callback?error=not_linked`,
		);
	});

	it('validates the exchange payload and rejects invalid exchange codes', async () => {
		const invalid = await request(app.getHttpServer())
			.post('/api/v1/auth/github/exchange')
			.send({ code: 'not-a-valid-code' })
			.expect(401);
		expect((invalid.body as { code: string }).code).toBe('UNAUTHORIZED');

		const missing = await request(app.getHttpServer())
			.post('/api/v1/auth/github/exchange')
			.send({})
			.expect(400);
		expect((missing.body as { code: string }).code).toBe('VALIDATION_ERROR');
	});

	it('rejects replaying a login callback state/cookie nonce', async () => {
		const { username } = await registerUser();
		const identity = nextGithubIdentity();
		await prisma.developer.update({
			where: { username },
			data: {
				githubId: String(identity.id),
				githubUsername: identity.login,
			},
		});
		userBody = { ...userBody, id: identity.id, login: identity.login };
		const login = await startLogin();
		await callback(
			{ code: 'login-n1', state: login.state },
			login.cookie,
		).expect(302);
		const replay = await callback(
			{ code: 'login-n2', state: login.state },
			login.cookie,
		).expect(302);

		expect(replay.headers.location).toBe(
			`${FRONTEND_URL}/auth/github/callback?error=invalid_state`,
		);
		expect(replay.headers.location).not.toContain('#code=');
	});

	it('rejects replaying an exchange code', async () => {
		const { username } = await registerUser();
		const identity = nextGithubIdentity();
		await prisma.developer.update({
			where: { username },
			data: {
				githubId: String(identity.id),
				githubUsername: identity.login,
			},
		});
		userBody = { ...userBody, id: identity.id, login: identity.login };
		const login = await startLogin();
		const callbackResponse = await callback(
			{ code: 'login-code', state: login.state },
			login.cookie,
		).expect(302);
		const exchangeCode = decodeURIComponent(
			callbackResponse.headers.location.split('#code=')[1],
		);

		await request(app.getHttpServer())
			.post('/api/v1/auth/github/exchange')
			.send({ code: exchangeCode })
			.expect(200);
		const replay = await request(app.getHttpServer())
			.post('/api/v1/auth/github/exchange')
			.send({ code: exchangeCode })
			.expect(401);

		expect((replay.body as { code: string }).code).toBe('UNAUTHORIZED');
	});
});
