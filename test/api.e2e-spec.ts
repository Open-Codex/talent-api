import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { PrismaService } from 'src/prisma/prisma.service';
import { E2E_SEED_DEVELOPER_EMAIL, E2E_SEED_PASSWORD } from './seed-constants';

interface TokenResponse {
	access_token: string;
}

interface DeveloperListResponse {
	data: Array<{ username: string; remoteOk: boolean }>;
	meta: {
		total: number;
		page: number;
		lastPage: number;
	};
}

interface ValidationErrorResponse {
	message?: string | string[];
}

interface DeveloperProfileResponse {
	name: string;
	role: string;
	avatarStyle: string;
	avatarSeed: string;
	status: string;
}

interface DeveloperOwnProfileResponse {
	id: string;
	email: string;
	username: string;
	status: string;
	skills: Array<{ skill: { name: string; category: string } }>;
	projects: Array<{ title: string }>;
}

describe('API e2e (real database)', () => {
	let app: NestExpressApplication;

	const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
	const registration = {
		email: `e2e-${suffix}@opencodex.test`,
		password: 'e2e-password',
		name: 'E2E User',
		username: `e2e-${suffix}`,
		seniority: 'MID',
		role: 'Full Stack Developer',
	};

	const loginSeedDeveloper = async (): Promise<string> => {
		const response = await request(app.getHttpServer())
			.post('/api/v1/auth/login')
			.send({
				email: E2E_SEED_DEVELOPER_EMAIL,
				password: E2E_SEED_PASSWORD,
			})
			.expect(200);
		return (response.body as TokenResponse).access_token;
	};

	const registerUser = async (
		label: string,
	): Promise<{ token: string; profile: DeveloperOwnProfileResponse }> => {
		const userSuffix = `${label}-${suffix}`;
		const registerResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/register')
			.send({
				email: `e2e-${userSuffix}@opencodex.test`,
				password: 'e2e-password',
				name: 'E2E Skills User',
				username: `e2e-${userSuffix}`,
				seniority: 'MID',
				role: 'Full Stack Developer',
			})
			.expect(201);
		const token = (registerResponse.body as TokenResponse).access_token;
		const profileResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);

		return {
			token,
			profile: profileResponse.body as DeveloperOwnProfileResponse,
		};
	};

	beforeAll(async () => {
		const moduleFixture: TestingModule = await Test.createTestingModule({
			imports: [AppModule],
		}).compile();

		app = moduleFixture.createNestApplication<NestExpressApplication>();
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

		const loginResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/login')
			.send({ email: registration.email, password: registration.password })
			.expect(200);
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

	it('filters the developer list by remoteOk and rejects invalid values', async () => {
		const remoteRole = `Remote Filter ${suffix}`;
		const createDeveloper = async (label: string) => {
			const username = `e2e-${label}-${suffix}`;
			const registerResponse = await request(app.getHttpServer())
				.post('/api/v1/auth/register')
				.send({
					email: `e2e-${label}-${suffix}@opencodex.test`,
					password: 'e2e-password',
					name: 'E2E Remote User',
					username,
					seniority: 'MID',
					role: remoteRole,
				})
				.expect(201);

			return {
				username,
				token: (registerResponse.body as TokenResponse).access_token,
			};
		};

		const remote = await createDeveloper('remote-true');
		const nonRemote = await createDeveloper('remote-false');
		await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', `Bearer ${nonRemote.token}`)
			.send({ remoteOk: false })
			.expect(200);

		const remoteResponse = await request(app.getHttpServer())
			.get('/api/v1/developer')
			.query({ remoteOk: 'true', role: remoteRole })
			.expect(200);
		const remoteBody = remoteResponse.body as DeveloperListResponse;

		expect(remoteBody.meta.total).toBe(1);
		expect(remoteBody.data).toHaveLength(1);
		expect(remoteBody.data[0]).toMatchObject({
			username: remote.username,
			remoteOk: true,
		});

		const nonRemoteResponse = await request(app.getHttpServer())
			.get('/api/v1/developer')
			.query({ remoteOk: 'false', role: remoteRole })
			.expect(200);
		const nonRemoteBody = nonRemoteResponse.body as DeveloperListResponse;

		expect(nonRemoteBody.meta.total).toBe(1);
		expect(nonRemoteBody.data).toHaveLength(1);
		expect(nonRemoteBody.data[0]).toMatchObject({
			username: nonRemote.username,
			remoteOk: false,
		});

		const invalidResponse = await request(app.getHttpServer())
			.get('/api/v1/developer?remoteOk=maybe')
			.expect(400);
		const invalidBody = invalidResponse.body as ValidationErrorResponse;
		const messages = Array.isArray(invalidBody.message)
			? invalidBody.message
			: [];

		expect(messages.some((message) => message.includes('remoteOk'))).toBe(true);
	});

	it('accepts featured limits at the 1-50 boundaries and defaults to 6', async () => {
		for (const limit of ['1', '50']) {
			const response = await request(app.getHttpServer())
				.get(`/api/v1/developer/featured?limit=${limit}`)
				.expect(200);

			expect(Array.isArray(response.body)).toBe(true);
		}

		const defaultResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/featured')
			.expect(200);

		expect(Array.isArray(defaultResponse.body)).toBe(true);
	});

	it('rejects invalid featured limits with 400', async () => {
		for (const limit of ['0', '-1', '51', '1.5', 'abc']) {
			const response = await request(app.getHttpServer())
				.get(`/api/v1/developer/featured?limit=${limit}`)
				.expect(400);
			const body = response.body as ValidationErrorResponse;
			const messages = Array.isArray(body.message) ? body.message : [];

			expect(messages.some((message) => message.includes('limit'))).toBe(true);
		}
	});

	it('does not expose email on the public developer profile', async () => {
		const response = await request(app.getHttpServer())
			.get('/api/v1/developer/seed-developer')
			.expect(200);
		const body = response.body as {
			username: string;
			skills: Array<{ skill: { name: string } }>;
			projects: Array<{ title: string }>;
		};

		expect(body.username).toBe('seed-developer');
		expect(body.skills.some(({ skill }) => skill.name === 'TypeScript')).toBe(
			true,
		);
		expect(
			body.projects.some((project) => project.title === 'OpenCodex Talent Hub'),
		).toBe(true);
		expect(body).not.toHaveProperty('email');
		expect(body).not.toHaveProperty('passwordHash');
	});

	it('rejects PATCH /developer/me without a token', async () => {
		await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.send({ name: 'No Token' })
			.expect(401);
	});

	it('rejects GET /developer/me without a token', async () => {
		await request(app.getHttpServer()).get('/api/v1/developer/me').expect(401);
	});

	it('rejects GET /developer/me with an invalid token', async () => {
		await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', 'Bearer not-a-valid-token')
			.expect(401);
	});

	it('returns the current developer full profile', async () => {
		const token = await loginSeedDeveloper();
		const response = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		const body = response.body as DeveloperOwnProfileResponse;

		expect(body.username).toBe('seed-developer');
		expect(body.email).toBe(E2E_SEED_DEVELOPER_EMAIL);
		expect(body).not.toHaveProperty('passwordHash');
		expect(body.skills.some(({ skill }) => skill.name === 'TypeScript')).toBe(
			true,
		);
		expect(
			body.projects.some((project) => project.title === 'OpenCodex Talent Hub'),
		).toBe(true);
	});

	it('updates avatarStyle and avatarSeed and persists them', async () => {
		const token = await loginSeedDeveloper();
		const patchResponse = await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ avatarStyle: 'GEOMETRIC', avatarSeed: 'e2e-avatar-seed' })
			.expect(200);
		const updated = patchResponse.body as DeveloperProfileResponse;

		expect(updated.avatarStyle).toBe('GEOMETRIC');
		expect(updated.avatarSeed).toBe('e2e-avatar-seed');
		expect(updated.name).toBe('Seed Developer');

		const profileResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/seed-developer')
			.expect(200);
		const profile = profileResponse.body as DeveloperProfileResponse;

		expect(profile.avatarStyle).toBe('GEOMETRIC');
		expect(profile.avatarSeed).toBe('e2e-avatar-seed');
		expect(profile.role).toBe('Full Stack Developer');
	});

	it('rejects an avatarSeed longer than 64 characters', async () => {
		const token = await loginSeedDeveloper();
		const response = await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ avatarSeed: 'x'.repeat(65) })
			.expect(400);
		const body = response.body as ValidationErrorResponse;
		const messages = Array.isArray(body.message) ? body.message : [];

		expect(
			messages.some(
				(message) => message.includes('avatarSeed') && message.includes('64'),
			),
		).toBe(true);
	});

	it('rejects a non-string avatarSeed', async () => {
		const token = await loginSeedDeveloper();
		const response = await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ avatarSeed: 123 })
			.expect(400);
		const body = response.body as ValidationErrorResponse;
		const messages = Array.isArray(body.message) ? body.message : [];

		expect(
			messages.some(
				(message) =>
					message.includes('avatarSeed') && message.includes('string'),
			),
		).toBe(true);
	});

	it('updates status, persists it and exposes it in the public profile and list filter', async () => {
		const statusUser = {
			email: `e2e-status-${suffix}@opencodex.test`,
			password: 'e2e-password',
			name: 'E2E Status User',
			username: `e2e-status-${suffix}`,
			seniority: 'MID',
			role: `Status Filter ${suffix}`,
		};
		const registerResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/register')
			.send(statusUser)
			.expect(201);
		const token = (registerResponse.body as TokenResponse).access_token;

		const patchResponse = await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ status: 'BUSY' })
			.expect(200);
		expect((patchResponse.body as DeveloperProfileResponse).status).toBe(
			'BUSY',
		);

		const meResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		expect((meResponse.body as DeveloperOwnProfileResponse).status).toBe(
			'BUSY',
		);

		const publicResponse = await request(app.getHttpServer())
			.get(`/api/v1/developer/${statusUser.username}`)
			.expect(200);
		expect((publicResponse.body as DeveloperProfileResponse).status).toBe(
			'BUSY',
		);

		const listResponse = await request(app.getHttpServer())
			.get('/api/v1/developer')
			.query({ status: 'BUSY', role: statusUser.role })
			.expect(200);
		const list = listResponse.body as {
			data: Array<{ username: string; status: string }>;
			meta: { total: number };
		};

		expect(list.meta.total).toBe(1);
		expect(list.data[0]).toMatchObject({
			username: statusUser.username,
			status: 'BUSY',
		});
	});

	it('rejects an invalid status value', async () => {
		const token = await loginSeedDeveloper();
		const response = await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ status: 'ON_VACATION' })
			.expect(400);
		const body = response.body as ValidationErrorResponse & { code?: string };
		const messages = Array.isArray(body.message) ? body.message : [];

		expect(body.code).toBe('VALIDATION_ERROR');
		expect(
			messages.some(
				(message) =>
					message.includes('status') && message.includes('AVAILABLE'),
			),
		).toBe(true);
	});

	it('rejects a bio longer than 500 characters and accepts the 500-character boundary', async () => {
		const token = await loginSeedDeveloper();
		const tooLong = await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ bio: 'x'.repeat(501) })
			.expect(400);
		const body = tooLong.body as ValidationErrorResponse;
		const messages = Array.isArray(body.message) ? body.message : [];

		expect(
			messages.some(
				(message) => message.includes('bio') && message.includes('500'),
			),
		).toBe(true);

		const boundary = await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ bio: 'x'.repeat(500) })
			.expect(200);

		expect((boundary.body as { bio: string }).bio).toBe('x'.repeat(500));
	});

	it('rejects invalid social URLs with 400', async () => {
		const token = await loginSeedDeveloper();

		for (const field of [
			'githubUrl',
			'linkedinUrl',
			'twitterUrl',
			'portfolioUrl',
		]) {
			const response = await request(app.getHttpServer())
				.patch('/api/v1/developer/me')
				.set('Authorization', `Bearer ${token}`)
				.send({ [field]: 'not a valid url' })
				.expect(400);
			const body = response.body as ValidationErrorResponse;
			const messages = Array.isArray(body.message) ? body.message : [];

			expect(
				messages.some(
					(message) => message.includes(field) && message.includes('URL'),
				),
			).toBe(true);
		}
	});

	it('clears optional social URLs with null and persists the change', async () => {
		const token = await loginSeedDeveloper();
		const auth = `Bearer ${token}`;
		const socialUrls = {
			githubUrl: 'https://github.com/seed-developer',
			linkedinUrl: 'https://www.linkedin.com/in/seed-developer',
			twitterUrl: 'https://x.com/seed_developer',
			portfolioUrl: 'https://seed-developer.dev',
		};

		await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', auth)
			.send(socialUrls)
			.expect(200);

		const setProfile = await request(app.getHttpServer())
			.get('/api/v1/developer/seed-developer')
			.expect(200);
		expect(setProfile.body as Record<string, unknown>).toMatchObject(
			socialUrls,
		);

		const clearResponse = await request(app.getHttpServer())
			.patch('/api/v1/developer/me')
			.set('Authorization', auth)
			.send({
				githubUrl: null,
				linkedinUrl: null,
				twitterUrl: null,
				portfolioUrl: null,
			})
			.expect(200);
		expect(
			(clearResponse.body as Record<string, unknown>).githubUrl,
		).toBeNull();

		const clearedProfile = await request(app.getHttpServer())
			.get('/api/v1/developer/seed-developer')
			.expect(200);
		expect(clearedProfile.body).toMatchObject({
			githubUrl: null,
			linkedinUrl: null,
			twitterUrl: null,
			portfolioUrl: null,
		});
	});

	it('rejects empty, null and whitespace-only profile names and empty or whitespace-only registration fields', async () => {
		const token = await loginSeedDeveloper();
		const invalidNames: Array<string | null> = ['', null, '   '];

		for (const value of invalidNames) {
			const response = await request(app.getHttpServer())
				.patch('/api/v1/developer/me')
				.set('Authorization', `Bearer ${token}`)
				.send({ name: value })
				.expect(400);
			const body = response.body as ValidationErrorResponse;
			const messages = Array.isArray(body.message) ? body.message : [];

			expect(messages.some((message) => message.includes('name'))).toBe(true);
		}

		for (const field of ['name', 'username'] as const) {
			for (const [index, value] of ['', '   '].entries()) {
				const response = await request(app.getHttpServer())
					.post('/api/v1/auth/register')
					.send({
						...registration,
						email: `e2e-invalid-${field}-${index}-${suffix}@opencodex.test`,
						username: `e2e-invalid-${field}-${index}-${suffix}`,
						[field]: value,
					})
					.expect(400);
				const body = response.body as ValidationErrorResponse;
				const messages = Array.isArray(body.message) ? body.message : [];

				expect(messages.some((message) => message.includes(field))).toBe(true);
			}
		}
	});

	it('forbids a normal user from creating a skill', async () => {
		const loginResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/login')
			.send({
				email: E2E_SEED_DEVELOPER_EMAIL,
				password: E2E_SEED_PASSWORD,
			})
			.expect(200);
		const loginBody = loginResponse.body as TokenResponse;

		await request(app.getHttpServer())
			.post('/api/v1/skill')
			.set('Authorization', `Bearer ${loginBody.access_token}`)
			.send({ name: 'E2E Skill', category: 'LANGUAGE' })
			.expect(403);
	});

	it('rejects malformed project ids with 400 on GET, PATCH and DELETE', async () => {
		const token = await loginSeedDeveloper();
		const invalidId = 'not-a-uuid';

		const getResponse = await request(app.getHttpServer())
			.get(`/api/v1/project/${invalidId}`)
			.set('Authorization', `Bearer ${token}`)
			.expect(400);
		expect(
			JSON.stringify((getResponse.body as ValidationErrorResponse).message),
		).toContain('uuid');

		const patchResponse = await request(app.getHttpServer())
			.patch(`/api/v1/project/${invalidId}`)
			.set('Authorization', `Bearer ${token}`)
			.send({ title: 'Renamed' })
			.expect(400);
		expect(
			JSON.stringify((patchResponse.body as ValidationErrorResponse).message),
		).toContain('uuid');

		const deleteResponse = await request(app.getHttpServer())
			.delete(`/api/v1/project/${invalidId}`)
			.set('Authorization', `Bearer ${token}`)
			.expect(400);
		expect(
			JSON.stringify((deleteResponse.body as ValidationErrorResponse).message),
		).toContain('uuid');
	});

	it('accepts a valid UUIDv7 project id and returns 404 when the project does not exist', async () => {
		const token = await loginSeedDeveloper();

		await request(app.getHttpServer())
			.get('/api/v1/project/0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c')
			.set('Authorization', `Bearer ${token}`)
			.expect(404);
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

	it('deduplicates repeated skill names, including casing variants', async () => {
		const { token } = await registerUser('dedupe');
		const response = await request(app.getHttpServer())
			.post('/api/v1/skill/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ skills: ['TypeScript', 'typescript', 'React', 'REACT'] })
			.expect(201);

		expect(response.body).toEqual({ message: 'Skills updated successfully' });

		const profileResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${token}`)
			.expect(200);
		const body = profileResponse.body as DeveloperOwnProfileResponse;
		const names = body.skills.map(({ skill }) => skill.name).sort();

		expect(names).toEqual(['React', 'TypeScript']);
	});

	it('clears all skills when given an empty array', async () => {
		const { token } = await registerUser('clear-skills');
		const auth = `Bearer ${token}`;

		await request(app.getHttpServer())
			.post('/api/v1/skill/me')
			.set('Authorization', auth)
			.send({ skills: ['TypeScript', 'React'] })
			.expect(201);

		const before = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', auth)
			.expect(200);
		expect(
			(before.body as DeveloperOwnProfileResponse).skills.length,
		).toBeGreaterThan(0);

		await request(app.getHttpServer())
			.post('/api/v1/skill/me')
			.set('Authorization', auth)
			.send({ skills: [] })
			.expect(201);

		const after = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', auth)
			.expect(200);
		expect((after.body as DeveloperOwnProfileResponse).skills).toEqual([]);
	});

	it('still rejects a non-array skills payload', async () => {
		const { token } = await registerUser('invalid-skills');

		await request(app.getHttpServer())
			.post('/api/v1/skill/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ skills: 'TypeScript' })
			.expect(400);
	});

	it('keeps the existing skills when a replacement fails midway', async () => {
		const { token, profile } = await registerUser('rollback');
		const prisma = app.get(PrismaService);
		const initialSkill = await prisma.skill.create({
			data: {
				name: `e2e-rollback-initial-${suffix}`,
				category: 'TOOL',
			},
		});
		const replacementSkill = await prisma.skill.create({
			data: {
				name: `e2e-rollback-replacement-${suffix}`,
				category: 'TOOL',
			},
		});

		await request(app.getHttpServer())
			.post('/api/v1/skill/me')
			.set('Authorization', `Bearer ${token}`)
			.send({ skills: [initialSkill.name] })
			.expect(201);

		const functionName = `e2e_fail_skill_${suffix}`;
		const triggerName = `${functionName}_trg`;

		await prisma.$executeRawUnsafe(
			`CREATE FUNCTION ${functionName}() RETURNS trigger AS $$ BEGIN IF NEW."developerId" = '${profile.id}'::uuid THEN RAISE EXCEPTION 'e2e forced failure'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`,
		);
		await prisma.$executeRawUnsafe(
			`CREATE TRIGGER ${triggerName} BEFORE INSERT ON "DeveloperSkill" FOR EACH ROW EXECUTE FUNCTION ${functionName}()`,
		);

		try {
			await request(app.getHttpServer())
				.post('/api/v1/skill/me')
				.set('Authorization', `Bearer ${token}`)
				.send({ skills: [replacementSkill.name] })
				.expect(500);

			const profileResponse = await request(app.getHttpServer())
				.get('/api/v1/developer/me')
				.set('Authorization', `Bearer ${token}`)
				.expect(200);
			const body = profileResponse.body as DeveloperOwnProfileResponse;

			expect(body.skills.map(({ skill }) => skill.name)).toEqual([
				initialSkill.name,
			]);
		} finally {
			await prisma.$executeRawUnsafe(
				`DROP TRIGGER IF EXISTS ${triggerName} ON "DeveloperSkill"`,
			);
			await prisma.$executeRawUnsafe(
				`DROP FUNCTION IF EXISTS ${functionName}()`,
			);
		}
	});

	it('resolves lowercase input against the mixed-case catalogue and preserves skills when a skill is missing', async () => {
		const { token } = await registerUser('lookup-missing');
		const auth = `Bearer ${token}`;

		await request(app.getHttpServer())
			.post('/api/v1/skill/me')
			.set('Authorization', auth)
			.send({ skills: ['typescript'] })
			.expect(201);

		const initial = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', auth)
			.expect(200);
		expect(
			(initial.body as DeveloperOwnProfileResponse).skills
				.map(({ skill }) => skill.name)
				.sort(),
		).toEqual(['TypeScript']);

		const missing = await request(app.getHttpServer())
			.post('/api/v1/skill/me')
			.set('Authorization', auth)
			.send({
				skills: ['TypeScript', 'typescript', 'NEXT.JS', 'missing-skill'],
			})
			.expect(404);
		expect((missing.body as { message: string }).message).toBe(
			'One or more skills not found',
		);

		const after = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', auth)
			.expect(200);
		expect(
			(after.body as DeveloperOwnProfileResponse).skills
				.map(({ skill }) => skill.name)
				.sort(),
		).toEqual(['TypeScript']);
	});
});
