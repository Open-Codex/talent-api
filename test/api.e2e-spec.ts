import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { E2E_SEED_DEVELOPER_EMAIL, E2E_SEED_PASSWORD } from './seed-constants';

interface TokenResponse {
	access_token: string;
}

interface DeveloperListResponse {
	data: Array<{ username: string }>;
	meta: {
		total: number;
		page: number;
		lastPage: number;
	};
}

interface ValidationErrorResponse {
	message?: string | string[];
}

describe('API e2e (real database)', () => {
	let app: INestApplication<App>;

	const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
	const registration = {
		email: `e2e-${suffix}@opencodex.test`,
		password: 'e2e-password',
		name: 'E2E User',
		username: `e2e-${suffix}`,
		seniority: 'MID',
		role: 'Full Stack Developer',
	};

	beforeAll(async () => {
		const moduleFixture: TestingModule = await Test.createTestingModule({
			imports: [AppModule],
		}).compile();

		app = moduleFixture.createNestApplication();
		configureApp(app);
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	it('registers and logs in a developer, returning a token', async () => {
		const registerResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/register')
			.send(registration)
			.expect(201);
		const registerBody = registerResponse.body as TokenResponse;

		expect(Object.keys(registerBody)).toEqual(['access_token']);
		expect(typeof registerBody.access_token).toBe('string');
		expect(registerBody.access_token.length).toBeGreaterThan(0);

		// Login still returns 201 (Nest's default for POST); B-API-09 / Step 31
		// changes it to 200 and updates this assertion.
		const loginResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/login')
			.send({ email: registration.email, password: registration.password })
			.expect(201);
		const loginBody = loginResponse.body as TokenResponse;

		expect(Object.keys(loginBody)).toEqual(['access_token']);
		expect(typeof loginBody.access_token).toBe('string');
		expect(loginBody.access_token.length).toBeGreaterThan(0);
	});

	it('lists the seeded developer with the paginated { data, meta } shape', async () => {
		const response = await request(app.getHttpServer())
			.get('/api/v1/developer?location=Remote')
			.expect(200);
		const body = response.body as DeveloperListResponse;

		expect(Array.isArray(body.data)).toBe(true);
		expect(
			body.data.some((developer) => developer.username === 'seed-developer'),
		).toBe(true);
		expect(body.meta.total).toBeGreaterThanOrEqual(1);
		expect(body.meta.page).toBe(1);
		expect(typeof body.meta.lastPage).toBe('number');
	});

	it('rejects PATCH /developer/me without a token', async () => {
		await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.send({ name: 'No Token' })
			.expect(401);
	});

	it('forbids a normal user from creating a skill', async () => {
		const loginResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/login')
			.send({
				email: E2E_SEED_DEVELOPER_EMAIL,
				password: E2E_SEED_PASSWORD,
			})
			.expect(201);
		const loginBody = loginResponse.body as TokenResponse;

		await request(app.getHttpServer())
			.post('/api/v1/skill')
			.set('Authorization', `Bearer ${loginBody.access_token}`)
			.send({ name: 'E2E Skill', category: 'LANGUAGE' })
			.expect(403);
	});

	it('rejects an unknown DTO field', async () => {
		const response = await request(app.getHttpServer())
			.post('/api/v1/auth/register')
			.send({ ...registration, unexpected: true })
			.expect(400);
		const body = response.body as ValidationErrorResponse;
		const messages = Array.isArray(body.message) ? body.message : [];

		expect(messages.some((message) => message.includes('unexpected'))).toBe(
			true,
		);
	});
});
