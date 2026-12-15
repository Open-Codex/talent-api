import { Controller, Get, Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { HttpExceptionFilter } from 'src/common/filters/http-exception.filter';
import { E2E_SEED_DEVELOPER_EMAIL, E2E_SEED_PASSWORD } from './seed-constants';

interface ErrorBody {
	statusCode: number;
	message: string | string[];
	error: string;
	code: string;
}

@Controller('boom')
class BoomController {
	@Get()
	boom(): never {
		throw new Error('internal secret detail');
	}
}

describe('Error response format (e2e)', () => {
	let app: NestExpressApplication;
	const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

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

	it('returns the stable shape with UNAUTHORIZED on 401', async () => {
		const response = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.expect(401);

		expect(response.body).toEqual({
			statusCode: 401,
			message: 'Unauthorized',
			error: 'Unauthorized',
			code: 'UNAUTHORIZED',
		});
	});

	it('returns the stable shape with FORBIDDEN on 403', async () => {
		const loginResponse = await request(app.getHttpServer())
			.post('/api/v1/auth/login')
			.send({
				email: E2E_SEED_DEVELOPER_EMAIL,
				password: E2E_SEED_PASSWORD,
			})
			.expect(200);
		const token = (loginResponse.body as { access_token: string }).access_token;

		const response = await request(app.getHttpServer())
			.post('/api/v1/skill')
			.set('Authorization', `Bearer ${token}`)
			.send({ name: 'E2E Error Format Skill', category: 'LANGUAGE' })
			.expect(403);

		expect(response.body).toEqual({
			statusCode: 403,
			message: 'Access denied',
			error: 'Forbidden',
			code: 'FORBIDDEN',
		});
	});

	it('returns the stable shape with NOT_FOUND on 404', async () => {
		const response = await request(app.getHttpServer())
			.get(`/api/v1/developer/missing-${suffix}`)
			.expect(404);

		expect(response.body).toEqual({
			statusCode: 404,
			message: 'Developer not found',
			error: 'Not Found',
			code: 'NOT_FOUND',
		});
	});

	it('returns the stable shape with VALIDATION_ERROR on 400', async () => {
		const response = await request(app.getHttpServer())
			.post('/api/v1/auth/register')
			.send({ email: 'not-an-email' })
			.expect(400);
		const body = response.body as ErrorBody;

		expect(body).toMatchObject({
			statusCode: 400,
			error: 'Bad Request',
			code: 'VALIDATION_ERROR',
		});
		expect(Array.isArray(body.message)).toBe(true);
		expect(
			(body.message as string[]).some((message) => message.includes('email')),
		).toBe(true);
	});

	it('returns the stable shape with CONFLICT on 409', async () => {
		const response = await request(app.getHttpServer())
			.post('/api/v1/auth/register')
			.send({
				email: E2E_SEED_DEVELOPER_EMAIL,
				password: 'e2e-password',
				name: 'Conflict User',
				username: `conflict-${suffix}`,
				seniority: 'MID',
				role: 'Full Stack Developer',
			})
			.expect(409);

		expect(response.body).toEqual({
			statusCode: 409,
			message: 'Email or username already in use',
			error: 'Conflict',
			code: 'CONFLICT',
		});
	});

	it('normalizes the router 404 with NOT_FOUND', async () => {
		const response = await request(app.getHttpServer())
			.get('/api/v1/route-that-does-not-exist')
			.expect(404);
		const body = response.body as ErrorBody;

		expect(body).toMatchObject({
			statusCode: 404,
			error: 'Not Found',
			code: 'NOT_FOUND',
		});
		expect(typeof body.message).toBe('string');
	});

	it('returns a generic 500 without leaking error details', async () => {
		const loggerError = jest
			.spyOn(Logger.prototype, 'error')
			.mockImplementation();
		const moduleRef = await Test.createTestingModule({
			controllers: [BoomController],
		}).compile();
		const boomApp = moduleRef.createNestApplication<NestExpressApplication>();
		boomApp.useGlobalFilters(new HttpExceptionFilter());
		await boomApp.init();

		try {
			const response = await request(boomApp.getHttpServer())
				.get('/boom')
				.expect(500);

			expect(response.body).toEqual({
				statusCode: 500,
				message: 'Internal server error',
				error: 'Internal Server Error',
				code: 'INTERNAL_ERROR',
			});
			expect(JSON.stringify(response.body)).not.toContain(
				'internal secret detail',
			);
			expect(loggerError).toHaveBeenCalled();
		} finally {
			loggerError.mockRestore();
			await boomApp.close();
		}
	});
});
