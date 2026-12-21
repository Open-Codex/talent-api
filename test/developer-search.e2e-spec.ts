import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';

interface TokenResponse {
	access_token: string;
}

interface DeveloperListResponse {
	data: Array<{
		username: string;
		name: string;
		role: string;
		featured: boolean;
		email?: string;
		passwordHash?: string;
	}>;
	meta: {
		total: number;
		page: number;
		lastPage: number;
	};
}

describe('Developer search e2e (real database)', () => {
	let app: NestExpressApplication;

	const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
	const nameToken = `NameToken${suffix}`;
	const userToken = `UserToken${suffix}`;
	const roleToken = `RoleToken${suffix}`;
	const alphaUsername = `alpha-${suffix}`;
	const gammaUsername = `gamma-${suffix}`;

	beforeAll(async () => {
		const moduleFixture: TestingModule = await Test.createTestingModule({
			imports: [AppModule],
		}).compile();

		app = moduleFixture.createNestApplication<NestExpressApplication>();
		configureApp(app);
		await app.init();

		const register = async (payload: {
			email: string;
			name: string;
			username: string;
			seniority: string;
			role: string;
		}) => {
			const response = await request(app.getHttpServer())
				.post('/api/v1/auth/register')
				.send({ ...payload, password: 'e2e-password' })
				.expect(201);

			return response.body as TokenResponse;
		};

		await register({
			email: `alpha-${suffix}@opencodex.test`,
			name: nameToken,
			username: alphaUsername,
			seniority: 'MID',
			role: 'Engineer Alpha',
		});
		await register({
			email: `beta-${suffix}@opencodex.test`,
			name: 'Beta Engineer',
			username: userToken,
			seniority: 'SENIOR',
			role: 'Frontend Beta',
		});
		await register({
			email: `gamma-${suffix}@opencodex.test`,
			name: 'Gamma Engineer',
			username: gammaUsername,
			seniority: 'MID',
			role: roleToken,
		});
	});

	afterAll(async () => {
		await app.close();
	});

	const search = (query: Record<string, string | string[] | number>) =>
		request(app.getHttpServer()).get('/api/v1/developer').query(query);

	it('matches a name fragment case-insensitively and keeps the listing shape', async () => {
		const response = await search({
			search: nameToken.toUpperCase(),
			limit: 50,
		}).expect(200);
		const body = response.body as DeveloperListResponse;

		expect(body.data.map((developer) => developer.username)).toEqual([
			alphaUsername,
		]);
		expect(body.meta).toEqual({ total: 1, page: 1, lastPage: 1 });
		expect(body.data[0]).not.toHaveProperty('email');
		expect(body.data[0]).not.toHaveProperty('passwordHash');
	});

	it('matches a username fragment case-insensitively', async () => {
		const response = await search({
			search: userToken.toLowerCase(),
			limit: 50,
		}).expect(200);
		const body = response.body as DeveloperListResponse;

		expect(body.data.map((developer) => developer.username)).toEqual([
			userToken,
		]);
		expect(body.meta.total).toBe(1);
	});

	it('matches a role fragment case-insensitively', async () => {
		const response = await search({
			search: roleToken.toUpperCase(),
			limit: 50,
		}).expect(200);
		const body = response.body as DeveloperListResponse;

		expect(body.data.map((developer) => developer.username)).toEqual([
			gammaUsername,
		]);
		expect(body.meta.total).toBe(1);
	});

	it('combines search with existing filters and paginates the matches', async () => {
		const filtered = await search({
			search: suffix,
			seniority: 'SENIOR',
			limit: 50,
		}).expect(200);
		const filteredBody = filtered.body as DeveloperListResponse;

		expect(filteredBody.data.map((developer) => developer.username)).toEqual([
			userToken,
		]);
		expect(filteredBody.meta.total).toBe(1);

		const firstPage = await search({
			search: suffix,
			limit: 2,
			page: 1,
		}).expect(200);
		const firstBody = firstPage.body as DeveloperListResponse;

		expect(firstBody.data).toHaveLength(2);
		expect(firstBody.meta).toEqual({ total: 3, page: 1, lastPage: 2 });

		const secondPage = await search({
			search: suffix,
			limit: 2,
			page: 2,
		}).expect(200);
		const secondBody = secondPage.body as DeveloperListResponse;

		expect(secondBody.data).toHaveLength(1);
		expect(secondBody.meta).toEqual({ total: 3, page: 2, lastPage: 2 });

		const combinedUsernames = [
			...firstBody.data.map((developer) => developer.username),
			...secondBody.data.map((developer) => developer.username),
		].sort();

		expect(combinedUsernames).toEqual(
			[alphaUsername, userToken, gammaUsername].sort(),
		);
	});

	it('returns an empty page for a term with no matches', async () => {
		const response = await search({
			search: `no-match-${suffix}`,
			limit: 50,
		}).expect(200);
		const body = response.body as DeveloperListResponse;

		expect(body.data).toEqual([]);
		expect(body.meta).toEqual({ total: 0, page: 1, lastPage: 0 });
	});

	it('ignores whitespace-only search terms', async () => {
		const response = await search({
			search: '   ',
			limit: 50,
		}).expect(200);
		const body = response.body as DeveloperListResponse;

		expect(body.meta.total).toBeGreaterThanOrEqual(3);
		expect(body.data.map((developer) => developer.username)).toEqual(
			expect.arrayContaining([alphaUsername, userToken, gammaUsername]),
		);
	});

	it('rejects a non-string search parameter with 400', async () => {
		await search({ search: [suffix, 'extra'] }).expect(400);
	});
});
