import { ConflictException, NotFoundException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { decryptToken } from 'src/common/crypto/token-cipher';
import { AuthService } from 'src/modules/auth/auth.service';
import { GithubApiClient } from 'src/modules/auth/github/github-api.client';
import { GithubOAuthService } from 'src/modules/auth/github/github-oauth.service';
import { GithubOAuthStateService } from 'src/modules/auth/github/github-oauth-state.service';
import { PrismaService } from 'src/prisma/prisma.service';

const FRONTEND_URL = 'http://localhost:3000';
const STATE_COOKIE = 'oct_github_oauth_state';

interface Identity {
	id: number;
	login: string;
}

interface OAuthMockEntry {
	code: string;
	identity: Identity;
	access: string;
	refresh: string;
}

interface StoredLink {
	githubId: string | null;
	githubUsername: string | null;
	githubAccessToken: string | null;
	githubRefreshToken: string | null;
	githubTokenExpiresAt: Date | null;
	githubLinkedAt: Date | null;
}

interface OwnProfile {
	id: string;
	username: string;
	githubLinked: boolean;
	githubUsername: string | null;
}

const EMPTY_LINK: StoredLink = {
	githubId: null,
	githubUsername: null,
	githubAccessToken: null,
	githubRefreshToken: null,
	githubTokenExpiresAt: null,
	githubLinkedAt: null,
};

const LINK_SELECT = {
	githubId: true,
	githubUsername: true,
	githubAccessToken: true,
	githubRefreshToken: true,
	githubTokenExpiresAt: true,
	githubLinkedAt: true,
} as const;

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

async function waitForBlockedDeveloperUpdates(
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

	throw new Error('Timed out waiting for blocked developer updates');
}

describe('GitHub link race probes (mocked GitHub provider)', () => {
	let app: NestExpressApplication;
	let prisma: PrismaService;
	let fetchSpy: jest.SpyInstance;
	let githubIdentitySequence = 0;
	let byCode = new Map<string, OAuthMockEntry>();
	let byAccess = new Map<string, OAuthMockEntry>();

	const nextIdentity = (): Identity => {
		githubIdentitySequence += 1;
		const id =
			900_000_000 + (Date.now() % 1_000_000) * 100 + githubIdentitySequence;

		return { id, login: `gh-probe-${id}` };
	};

	const mockOAuth = (entries: OAuthMockEntry[]): void => {
		byCode = new Map(entries.map((entry) => [entry.code, entry]));
		byAccess = new Map(entries.map((entry) => [entry.access, entry]));
	};

	const registerUser = async (): Promise<{
		token: string;
		username: string;
	}> => {
		const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
		const username = `gh-probe-${suffix}`;
		const response = await request(app.getHttpServer())
			.post('/api/v1/auth/register')
			.send({
				email: `${username}@opencodex.test`,
				password: 'e2e-password',
				name: 'GitHub Probe User',
				username,
				seniority: 'MID',
				role: 'Full Stack Developer',
			})
			.expect(201);

		return {
			token: (response.body as { access_token: string }).access_token,
			username,
		};
	};

	const requireDeveloperId = async (username: string): Promise<string> => {
		const developer = await prisma.developer.findUnique({
			where: { username },
			select: { id: true },
		});

		if (!developer) {
			throw new Error(`Expected developer ${username}`);
		}

		return developer.id;
	};

	const readLink = async (id: string): Promise<StoredLink> => {
		const stored = await prisma.developer.findUnique({
			where: { id },
			select: LINK_SELECT,
		});

		if (!stored) {
			throw new Error(`Expected developer ${id}`);
		}

		return stored;
	};

	const startLink = async (
		token: string,
	): Promise<{
		state: string;
		cookie: string;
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

		return {
			state,
			cookie: `${STATE_COOKIE}=${nonce ?? ''}`,
		};
	};

	const startLogin = async (): Promise<{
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
		byCode = new Map();
		byAccess = new Map();
		fetchSpy = jest
			.spyOn(globalThis, 'fetch')
			.mockImplementation(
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
						const body = JSON.parse(rawBody) as { code?: string };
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
						const access = (headers.Authorization ?? '').replace(
							/^Bearer /,
							'',
						);
						const entry = byAccess.get(access);

						if (!entry) {
							return Promise.reject(
								new Error('Unexpected GitHub access token'),
							);
						}

						return Promise.resolve(
							githubResponse({
								id: entry.identity.id,
								login: entry.identity.login,
								name: 'GitHub Probe',
								email: null,
								avatar_url: 'https://avatars.githubusercontent.com/u/1',
							}),
						);
					}

					return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
				},
			);
	});

	afterEach(() => {
		fetchSpy.mockRestore();
	});

	it('S1 keeps exactly one winner when two callbacks race for the same developer', async () => {
		const { token, username } = await registerUser();
		const developerId = await requireDeveloperId(username);
		const firstFlow = await startLink(token);
		const secondFlow = await startLink(token);
		const identityA = nextIdentity();
		const identityB = nextIdentity();
		const entryA: OAuthMockEntry = {
			code: 'probe-race-a',
			identity: identityA,
			access: 'gho_probe_race_a',
			refresh: 'ghr_probe_race_a',
		};
		const entryB: OAuthMockEntry = {
			code: 'probe-race-b',
			identity: identityB,
			access: 'gho_probe_race_b',
			refresh: 'ghr_probe_race_b',
		};
		mockOAuth([entryA, entryB]);

		let releaseLock = (): void => undefined;
		const lockReleased = new Promise<void>((resolve) => {
			releaseLock = resolve;
		});
		let markLocked = (): void => undefined;
		const lockHeld = new Promise<void>((resolve) => {
			markLocked = resolve;
		});
		const lockTransaction = prisma.$transaction(
			async (tx) => {
				await tx.$queryRaw`SELECT id FROM "Developer" WHERE id = ${developerId} FOR UPDATE`;
				markLocked();
				await lockReleased;
			},
			{ timeout: 20_000, maxWait: 5_000 },
		);

		await lockHeld;
		const pending = Promise.all([
			callback({ code: entryA.code, state: firstFlow.state }, firstFlow.cookie),
			callback(
				{ code: entryB.code, state: secondFlow.state },
				secondFlow.cookie,
			),
		]);

		try {
			await waitForBlockedDeveloperUpdates(prisma, 2);
		} finally {
			releaseLock();
			await lockTransaction;
		}

		const responses = await pending;
		const locations = responses.map((response) => response.headers.location);
		expect(responses.map((response) => response.status)).toEqual([302, 302]);
		expect(
			locations.filter(
				(location) => location === `${FRONTEND_URL}/dashboard?github=linked`,
			),
		).toHaveLength(1);
		expect(
			locations.filter(
				(location) =>
					location ===
					`${FRONTEND_URL}/dashboard?github=error&reason=already_linked`,
			),
		).toHaveLength(1);

		const stored = await readLink(developerId);
		const winner = [entryA, entryB].find(
			(entry) => String(entry.identity.id) === stored.githubId,
		);

		if (!winner) {
			throw new Error('Expected the stored githubId to match one callback');
		}

		expect(stored.githubUsername).toBe(winner.identity.login);
		expect(stored.githubAccessToken).not.toBe(winner.access);
		expect(stored.githubRefreshToken).not.toBe(winner.refresh);
		expect(decryptToken(String(stored.githubAccessToken))).toBe(winner.access);
		expect(decryptToken(String(stored.githubRefreshToken))).toBe(
			winner.refresh,
		);
		expect(stored.githubTokenExpiresAt).toBeInstanceOf(Date);
		expect(stored.githubLinkedAt).toBeInstanceOf(Date);
	}, 30_000);

	it('S1/S2 preserves first link, idempotent relink, conflicts, login and unlink behavior', async () => {
		const first = await registerUser();
		const second = await registerUser();
		const firstId = await requireDeveloperId(first.username);
		const secondId = await requireDeveloperId(second.username);
		const identity = nextIdentity();
		const otherIdentity = nextIdentity();

		const firstFlow = await startLink(first.token);
		mockOAuth([
			{
				code: 'probe-link',
				identity,
				access: 'gho_probe_link',
				refresh: 'ghr_probe_link',
			},
		]);
		const linked = await callback(
			{ code: 'probe-link', state: firstFlow.state },
			firstFlow.cookie,
		);
		expect(linked.status).toBe(302);
		expect(linked.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=linked`,
		);

		const afterFirst = await readLink(firstId);
		expect(afterFirst.githubId).toBe(String(identity.id));
		expect(afterFirst.githubUsername).toBe(identity.login);
		expect(afterFirst.githubAccessToken).not.toBe('gho_probe_link');
		expect(afterFirst.githubRefreshToken).not.toBe('ghr_probe_link');
		expect(decryptToken(String(afterFirst.githubAccessToken))).toBe(
			'gho_probe_link',
		);
		expect(decryptToken(String(afterFirst.githubRefreshToken))).toBe(
			'ghr_probe_link',
		);
		expect(afterFirst.githubTokenExpiresAt).toBeInstanceOf(Date);
		expect(afterFirst.githubLinkedAt).toBeInstanceOf(Date);

		const meResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${first.token}`)
			.expect(200);
		const me = meResponse.body as OwnProfile;
		expect(me.githubLinked).toBe(true);
		expect(me.githubUsername).toBe(identity.login);
		const serializedMe = JSON.stringify(meResponse.body);
		expect(serializedMe).not.toContain('gho_probe_link');
		expect(serializedMe).not.toContain('ghr_probe_link');
		expect(serializedMe).not.toContain('githubId');
		expect(serializedMe).not.toContain('githubAccessToken');
		expect(serializedMe).not.toContain('githubRefreshToken');

		const publicResponse = await request(app.getHttpServer())
			.get(`/api/v1/developer/${first.username}`)
			.expect(200);
		const serializedPublic = JSON.stringify(publicResponse.body);
		expect(serializedPublic).not.toContain('githubLinked');
		expect(serializedPublic).not.toContain('githubUsername');
		expect(serializedPublic).not.toContain('gho_probe_link');

		const relinkFlow = await startLink(first.token);
		mockOAuth([
			{
				code: 'probe-relink',
				identity,
				access: 'gho_probe_relink',
				refresh: 'ghr_probe_relink',
			},
		]);
		const relinked = await callback(
			{ code: 'probe-relink', state: relinkFlow.state },
			relinkFlow.cookie,
		);
		expect(relinked.status).toBe(302);
		expect(relinked.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=linked`,
		);
		const afterRelink = await readLink(firstId);
		expect(afterRelink.githubId).toBe(String(identity.id));
		expect(afterRelink.githubUsername).toBe(identity.login);
		expect(decryptToken(String(afterRelink.githubAccessToken))).toBe(
			'gho_probe_relink',
		);
		expect(decryptToken(String(afterRelink.githubRefreshToken))).toBe(
			'ghr_probe_relink',
		);

		const beforeOther = await readLink(firstId);
		const otherFlow = await startLink(first.token);
		mockOAuth([
			{
				code: 'probe-other',
				identity: otherIdentity,
				access: 'gho_probe_other',
				refresh: 'ghr_probe_other',
			},
		]);
		const otherResponse = await callback(
			{ code: 'probe-other', state: otherFlow.state },
			otherFlow.cookie,
		);
		expect(otherResponse.status).toBe(302);
		expect(otherResponse.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=error&reason=already_linked`,
		);
		expect(await readLink(firstId)).toEqual(beforeOther);

		const secondFlow = await startLink(second.token);
		mockOAuth([
			{
				code: 'probe-taken',
				identity,
				access: 'gho_probe_taken',
				refresh: 'ghr_probe_taken',
			},
		]);
		const takenResponse = await callback(
			{ code: 'probe-taken', state: secondFlow.state },
			secondFlow.cookie,
		);
		expect(takenResponse.status).toBe(302);
		expect(takenResponse.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=error&reason=github_taken`,
		);
		expect(await readLink(secondId)).toEqual(EMPTY_LINK);

		const login = await startLogin();
		mockOAuth([
			{
				code: 'probe-login',
				identity,
				access: 'gho_probe_login',
				refresh: 'ghr_probe_login',
			},
		]);
		const loginResponse = await callback(
			{ code: 'probe-login', state: login.state },
			login.cookie,
		);
		expect(loginResponse.status).toBe(302);
		const loginLocation = loginResponse.headers.location;
		expect(
			loginLocation.startsWith(`${FRONTEND_URL}/auth/github/callback#code=`),
		).toBe(true);
		const exchangeCode = decodeURIComponent(loginLocation.split('#code=')[1]);
		const exchange = await request(app.getHttpServer())
			.post('/api/v1/auth/github/exchange')
			.send({ code: exchangeCode })
			.expect(200);
		expect(
			String((exchange.body as { access_token?: string }).access_token),
		).toBeTruthy();
		const afterLogin = await readLink(firstId);
		expect(decryptToken(String(afterLogin.githubAccessToken))).toBe(
			'gho_probe_login',
		);
		expect(decryptToken(String(afterLogin.githubRefreshToken))).toBe(
			'ghr_probe_login',
		);

		await request(app.getHttpServer())
			.delete('/api/v1/auth/github/link')
			.set('Authorization', `Bearer ${first.token}`)
			.expect(200, { message: 'GitHub account unlinked' });
		expect(await readLink(firstId)).toEqual(EMPTY_LINK);
		const meAfterResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${first.token}`)
			.expect(200);
		expect((meAfterResponse.body as OwnProfile).githubLinked).toBe(false);
		expect((meAfterResponse.body as OwnProfile).githubUsername).toBeNull();

		const loginAfter = await startLogin();
		mockOAuth([
			{
				code: 'probe-login-after',
				identity,
				access: 'gho_probe_after',
				refresh: 'ghr_probe_after',
			},
		]);
		const afterUnlinkLogin = await callback(
			{ code: 'probe-login-after', state: loginAfter.state },
			loginAfter.cookie,
		);
		expect(afterUnlinkLogin.status).toBe(302);
		expect(afterUnlinkLogin.headers.location).toBe(
			`${FRONTEND_URL}/auth/github/callback?error=not_linked`,
		);
		expect(await readLink(firstId)).toEqual(EMPTY_LINK);
	}, 30_000);

	it('S2 lets only one developer win when two race for the same GitHub account', async () => {
		for (let iteration = 0; iteration < 2; iteration += 1) {
			const first = await registerUser();
			const second = await registerUser();
			const firstId = await requireDeveloperId(first.username);
			const secondId = await requireDeveloperId(second.username);
			const identity = nextIdentity();
			const firstFlow = await startLink(first.token);
			const secondFlow = await startLink(second.token);
			const firstCode = `probe-taken-race-a-${iteration}`;
			const secondCode = `probe-taken-race-b-${iteration}`;
			const firstAccess = `gho_probe_taken_race_a_${iteration}`;
			const secondAccess = `gho_probe_taken_race_b_${iteration}`;
			mockOAuth([
				{
					code: firstCode,
					identity,
					access: firstAccess,
					refresh: `ghr_probe_taken_race_a_${iteration}`,
				},
				{
					code: secondCode,
					identity,
					access: secondAccess,
					refresh: `ghr_probe_taken_race_b_${iteration}`,
				},
			]);

			const responses = await Promise.all([
				callback({ code: firstCode, state: firstFlow.state }, firstFlow.cookie),
				callback(
					{ code: secondCode, state: secondFlow.state },
					secondFlow.cookie,
				),
			]);
			const locations = responses.map((response) => response.headers.location);
			expect(responses.map((response) => response.status)).toEqual([302, 302]);
			expect(locations).toContain(`${FRONTEND_URL}/dashboard?github=linked`);
			expect(locations).toContain(
				`${FRONTEND_URL}/dashboard?github=error&reason=github_taken`,
			);

			const owners = await prisma.developer.findMany({
				where: { githubId: String(identity.id) },
				select: { id: true, ...LINK_SELECT },
			});
			expect(owners).toHaveLength(1);
			const winner = owners[0];

			if (!winner) {
				throw new Error('Expected one winning developer');
			}

			const winnerIsFirst = winner.id === firstId;
			const winnerLocation = winnerIsFirst ? locations[0] : locations[1];
			const loserId = winnerIsFirst ? secondId : firstId;
			expect(winnerLocation).toBe(`${FRONTEND_URL}/dashboard?github=linked`);
			expect(winner.githubUsername).toBe(identity.login);
			expect(decryptToken(String(winner.githubAccessToken))).toBe(
				winnerIsFirst ? firstAccess : secondAccess,
			);
			expect(await readLink(loserId)).toEqual(EMPTY_LINK);
		}
	}, 30_000);

	it('S2 maps a real unique-constraint collision on updateMany to github_taken', async () => {
		const first = await registerUser();
		const second = await registerUser();
		const firstId = await requireDeveloperId(first.username);
		const secondId = await requireDeveloperId(second.username);
		const identity = nextIdentity();
		let arrived = 0;
		let releaseGate = (): void => undefined;
		const gate = new Promise<void>((resolve) => {
			releaseGate = resolve;
		});
		const passBarrier = async (): Promise<void> => {
			arrived += 1;

			if (arrived === 2) {
				releaseGate();
			}

			await gate;
		};
		const wrappedPrisma = {
			developer: {
				findUnique: (args: unknown) =>
					prisma.developer.findUnique(args as never),
				update: async (args: unknown) => {
					await passBarrier();

					return prisma.developer.update(args as never);
				},
				updateMany: async (args: unknown) => {
					await passBarrier();

					return prisma.developer.updateMany(args as never);
				},
			},
		} as unknown as PrismaService;
		const service = new GithubOAuthService(
			wrappedPrisma,
			{} as AuthService,
			new GithubOAuthStateService(),
			{} as GithubApiClient,
		);
		const profile = {
			id: identity.id,
			login: identity.login,
			name: 'GitHub Probe',
			email: null,
			avatarUrl: 'https://avatars.githubusercontent.com/u/1',
		};
		const results = await Promise.allSettled([
			service.linkAccount(firstId, profile, {
				accessToken: 'gho_probe_unique_a',
				refreshToken: 'ghr_probe_unique_a',
				expiresInSeconds: 3600,
			}),
			service.linkAccount(secondId, profile, {
				accessToken: 'gho_probe_unique_b',
				refreshToken: 'ghr_probe_unique_b',
				expiresInSeconds: 3600,
			}),
		]);
		const fulfilled = results.filter((result) => result.status === 'fulfilled');
		const rejected = results.find(
			(result): result is PromiseRejectedResult => result.status === 'rejected',
		);
		expect(fulfilled).toHaveLength(1);
		expect(rejected).toBeDefined();
		expect(rejected?.reason).toBeInstanceOf(ConflictException);
		const conflict = rejected?.reason as ConflictException;
		expect(conflict.getStatus()).toBe(409);
		expect(conflict.message).toBe(
			'GitHub account is already linked to another developer',
		);

		const owners = await prisma.developer.findMany({
			where: { githubId: String(identity.id) },
			select: { id: true, ...LINK_SELECT },
		});
		expect(owners).toHaveLength(1);
		const winner = owners[0];

		if (!winner) {
			throw new Error('Expected one winning developer');
		}

		const winnerIsFirst = winner.id === firstId;
		expect(winner.githubUsername).toBe(identity.login);
		expect(decryptToken(String(winner.githubAccessToken))).toBe(
			winnerIsFirst ? 'gho_probe_unique_a' : 'gho_probe_unique_b',
		);
		expect(decryptToken(String(winner.githubRefreshToken))).toBe(
			winnerIsFirst ? 'ghr_probe_unique_a' : 'ghr_probe_unique_b',
		);
		expect(await readLink(winnerIsFirst ? secondId : firstId)).toEqual(
			EMPTY_LINK,
		);
	}, 30_000);

	it('S2 keeps link state single-use and rejects a replayed callback', async () => {
		const { token, username } = await registerUser();
		const developerId = await requireDeveloperId(username);
		const identity = nextIdentity();
		const flow = await startLink(token);
		mockOAuth([
			{
				code: 'probe-replay',
				identity,
				access: 'gho_probe_replay',
				refresh: 'ghr_probe_replay',
			},
		]);

		const first = await callback(
			{ code: 'probe-replay', state: flow.state },
			flow.cookie,
		);
		expect(first.status).toBe(302);
		expect(first.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=linked`,
		);
		const afterLink = await readLink(developerId);

		const replay = await callback(
			{ code: 'probe-replay', state: flow.state },
			flow.cookie,
		);
		expect(replay.status).toBe(302);
		expect(replay.headers.location).toBe(
			`${FRONTEND_URL}/dashboard?github=error&reason=invalid_state`,
		);
		expect(await readLink(developerId)).toEqual(afterLink);
	});

	it('S2 rejects a missing developer without writing any row', async () => {
		const identity = nextIdentity();
		const beforeCount = await prisma.developer.count();
		const service = app.get(GithubOAuthService);
		const error = await service
			.linkAccount(
				'00000000-0000-7000-8000-000000000000',
				{
					id: identity.id,
					login: identity.login,
					name: 'GitHub Probe',
					email: null,
					avatarUrl: 'https://avatars.githubusercontent.com/u/1',
				},
				{
					accessToken: 'gho_probe_missing',
					refreshToken: 'ghr_probe_missing',
					expiresInSeconds: 3600,
				},
			)
			.then(
				() => null,
				(caught: unknown) => caught,
			);

		expect(error).toBeInstanceOf(NotFoundException);
		expect((error as NotFoundException).message).toBe('Developer not found');
		expect(await prisma.developer.count()).toBe(beforeCount);
		expect(
			await prisma.developer.findFirst({
				where: { githubId: String(identity.id) },
			}),
		).toBeNull();
	});
});
