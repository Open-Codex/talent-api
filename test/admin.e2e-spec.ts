import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { E2E_SEED_ADMIN_EMAIL, E2E_SEED_PASSWORD } from './seed-constants';

const MISSING_ID = '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c';

interface TokenResponse {
	access_token: string;
}

interface SkillResponse {
	id: string;
	name: string;
	category: string;
}

interface DeveloperOwnResponse {
	id: string;
	username: string;
	name: string;
	skills: Array<{ skill: { name: string; category: string } }>;
	projects: Array<{ id: string; title: string }>;
}

interface FeaturedUpdateResponse {
	id: string;
	username: string;
	name: string;
	featured: boolean;
}

describe('Admin endpoints e2e (real database)', () => {
	let app: NestExpressApplication;

	const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
	let adminToken: string;
	let userToken: string;
	let userProfile: DeveloperOwnResponse;
	let skillA: SkillResponse;
	let skillB: SkillResponse;
	let skillC: SkillResponse;

	const login = async (email: string): Promise<string> => {
		const response = await request(app.getHttpServer())
			.post('/api/v1/auth/login')
			.send({ email, password: E2E_SEED_PASSWORD })
			.expect(200);

		return (response.body as TokenResponse).access_token;
	};

	beforeAll(async () => {
		const moduleFixture: TestingModule = await Test.createTestingModule({
			imports: [AppModule],
		}).compile();

		app = moduleFixture.createNestApplication<NestExpressApplication>();
		configureApp(app);
		await app.init();

		adminToken = await login(E2E_SEED_ADMIN_EMAIL);

		const registerResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/register')
			.send({
				email: `admin-e2e-${suffix}@opencodex.test`,
				password: 'e2e-password',
				name: 'Admin E2E User',
				username: `admin-e2e-${suffix}`,
				seniority: 'MID',
				role: 'Full Stack Developer',
			})
			.expect(201);
		userToken = (registerResponse.body as TokenResponse).access_token;

		const profileResponse = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('Authorization', `Bearer ${userToken}`)
			.expect(200);
		userProfile = profileResponse.body as DeveloperOwnResponse;

		const createSkill = async (
			label: string,
			category: string,
		): Promise<SkillResponse> => {
			const response = await request(app.getHttpServer())
				.post('/api/v1/skill')
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ name: `admin-${label}-${suffix}`, category })
				.expect(201);

			return response.body as SkillResponse;
		};

		skillA = await createSkill('skill-a', 'LANGUAGE');
		skillB = await createSkill('skill-b', 'TOOL');
		skillC = await createSkill('skill-c', 'DATABASE');

		await request(app.getHttpServer())
			.post('/api/v1/skill/me')
			.set('Authorization', `Bearer ${userToken}`)
			.send({ skills: [skillA.name, skillC.name] })
			.expect(201);

		await request(app.getHttpServer())
			.post('/api/v1/project')
			.set('Authorization', `Bearer ${userToken}`)
			.send({
				title: 'Admin e2e project',
				description: 'Project that must survive a skill deletion',
			})
			.expect(201);
	});

	afterAll(async () => {
		await app.close();
	});

	describe('PATCH /developer/:id/featured', () => {
		it('requires authentication and the ADMIN role', async () => {
			await request(app.getHttpServer())
				.patch(`/api/v1/developer/${userProfile.id}/featured`)
				.send({ featured: true })
				.expect(401);

			await request(app.getHttpServer())
				.patch(`/api/v1/developer/${userProfile.id}/featured`)
				.set('Authorization', `Bearer ${userToken}`)
				.send({ featured: true })
				.expect(403);
		});

		it('rejects malformed ids, invalid bodies and unknown developers', async () => {
			await request(app.getHttpServer())
				.patch('/api/v1/developer/not-a-uuid/featured')
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ featured: true })
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/developer/${userProfile.id}/featured`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({})
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/developer/${userProfile.id}/featured`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ featured: 'yes' })
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/developer/${userProfile.id}/featured`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ featured: true, systemRole: 'ADMIN' })
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/developer/${MISSING_ID}/featured`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ featured: true })
				.expect(404);
		});

		it('toggles featured and reflects the mark in the featured list and public profile', async () => {
			const enable = await request(app.getHttpServer())
				.patch(`/api/v1/developer/${userProfile.id}/featured`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ featured: true })
				.expect(200);
			const enabled = enable.body as FeaturedUpdateResponse;

			expect(enabled).toEqual({
				id: userProfile.id,
				username: userProfile.username,
				name: 'Admin E2E User',
				featured: true,
			});

			const featuredResponse = await request(app.getHttpServer())
				.get('/api/v1/developer/featured')
				.query({ limit: 50 })
				.expect(200);
			const featured = featuredResponse.body as FeaturedUpdateResponse[];

			expect(
				featured.some(
					(developer) => developer.username === userProfile.username,
				),
			).toBe(true);

			const publicProfile = await request(app.getHttpServer())
				.get(`/api/v1/developer/${userProfile.username}`)
				.expect(200);
			expect((publicProfile.body as { featured: boolean }).featured).toBe(true);

			await request(app.getHttpServer())
				.patch(`/api/v1/developer/${userProfile.id}/featured`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ featured: false })
				.expect(200);

			const afterDisable = await request(app.getHttpServer())
				.get('/api/v1/developer/featured')
				.query({ limit: 50 })
				.expect(200);
			const disabledList = afterDisable.body as FeaturedUpdateResponse[];

			expect(
				disabledList.some(
					(developer) => developer.username === userProfile.username,
				),
			).toBe(false);
		});
	});

	describe('PATCH /skill/:id', () => {
		it('requires authentication and the ADMIN role', async () => {
			await request(app.getHttpServer())
				.patch(`/api/v1/skill/${skillA.id}`)
				.send({ category: 'TOOL' })
				.expect(401);

			await request(app.getHttpServer())
				.patch(`/api/v1/skill/${skillA.id}`)
				.set('Authorization', `Bearer ${userToken}`)
				.send({ category: 'TOOL' })
				.expect(403);
		});

		it('rejects malformed ids, invalid payloads and unknown skills', async () => {
			await request(app.getHttpServer())
				.patch('/api/v1/skill/not-a-uuid')
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ category: 'TOOL' })
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/skill/${skillA.id}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({})
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/skill/${skillA.id}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ name: '   ' })
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/skill/${skillA.id}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ name: null })
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/skill/${skillA.id}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ category: 'INVALID' })
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/skill/${skillA.id}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ category: 'TOOL', unexpected: true })
				.expect(400);

			await request(app.getHttpServer())
				.patch(`/api/v1/skill/${MISSING_ID}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ category: 'TOOL' })
				.expect(404);
		});

		it('rejects renaming a skill to a name that already exists case-insensitively', async () => {
			await request(app.getHttpServer())
				.patch(`/api/v1/skill/${skillA.id}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ name: skillB.name.toUpperCase() })
				.expect(409);

			const response = await request(app.getHttpServer())
				.get('/api/v1/skill')
				.expect(200);
			const skills = response.body as SkillResponse[];
			const stored = skills.find((skill) => skill.id === skillA.id);

			expect(stored?.name).toBe(skillA.name);
		});

		it('updates the skill and the developer profiles that reference it', async () => {
			const newName = `${skillA.name}-renamed`;
			const response = await request(app.getHttpServer())
				.patch(`/api/v1/skill/${skillA.id}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.send({ name: `  ${newName.toUpperCase()}  `, category: 'FRAMEWORK' })
				.expect(200);

			expect(response.body).toEqual({
				id: skillA.id,
				name: newName,
				category: 'FRAMEWORK',
			});

			const ownProfile = await request(app.getHttpServer())
				.get('/api/v1/developer/me')
				.set('Authorization', `Bearer ${userToken}`)
				.expect(200);
			const profile = ownProfile.body as DeveloperOwnResponse;

			expect(profile.skills).toEqual(
				expect.arrayContaining([
					{
						skill: {
							name: newName,
							category: 'FRAMEWORK',
						},
					},
				]),
			);
			expect(profile.projects).toHaveLength(1);
		});
	});

	describe('DELETE /skill/:id', () => {
		it('requires authentication and the ADMIN role', async () => {
			await request(app.getHttpServer())
				.delete(`/api/v1/skill/${skillC.id}`)
				.expect(401);

			await request(app.getHttpServer())
				.delete(`/api/v1/skill/${skillC.id}`)
				.set('Authorization', `Bearer ${userToken}`)
				.expect(403);
		});

		it('rejects malformed ids and unknown skills', async () => {
			await request(app.getHttpServer())
				.delete('/api/v1/skill/not-a-uuid')
				.set('Authorization', `Bearer ${adminToken}`)
				.expect(400);

			await request(app.getHttpServer())
				.delete(`/api/v1/skill/${MISSING_ID}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.expect(404);
		});

		it('deletes the skill and only its profile assignments', async () => {
			const deleteResponse = await request(app.getHttpServer())
				.delete(`/api/v1/skill/${skillC.id}`)
				.set('Authorization', `Bearer ${adminToken}`)
				.expect(200);

			expect(deleteResponse.body).toEqual({ message: 'Skill deleted' });

			const skillsResponse = await request(app.getHttpServer())
				.get('/api/v1/skill')
				.expect(200);
			const remainingSkills = skillsResponse.body as SkillResponse[];
			const remainingIds = remainingSkills.map((skill) => skill.id);

			expect(remainingIds).not.toContain(skillC.id);
			expect(remainingIds).toEqual(
				expect.arrayContaining([skillA.id, skillB.id]),
			);

			const ownProfile = await request(app.getHttpServer())
				.get('/api/v1/developer/me')
				.set('Authorization', `Bearer ${userToken}`)
				.expect(200);
			const profile = ownProfile.body as DeveloperOwnResponse;

			expect(profile.id).toBe(userProfile.id);
			expect(profile.skills).toHaveLength(1);
			expect(profile.skills).toEqual([
				{
					skill: {
						name: `${skillA.name}-renamed`,
						category: 'FRAMEWORK',
					},
				},
			]);
			expect(profile.projects).toHaveLength(1);
			expect(profile.projects[0].title).toBe('Admin e2e project');

			await request(app.getHttpServer())
				.get(`/api/v1/developer/${userProfile.username}`)
				.expect(200);
		});
	});
});
