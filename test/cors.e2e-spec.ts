import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';

const PRODUCTION_ORIGINS = [
	'https://opencodex.app',
	'https://cv.opencodex.app',
];
const LOCAL_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];
const ALLOWED_METHODS = 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS';

describe('CORS (e2e)', () => {
	let app: NestExpressApplication;
	let productionApp: NestExpressApplication;

	const preflight = (target: NestExpressApplication, origin: string) =>
		request(target.getHttpServer())
			.options('/api/v1/developer/seed-developer')
			.set('Origin', origin)
			.set('Access-Control-Request-Method', 'GET');

	beforeAll(async () => {
		const originalNodeEnv = process.env.NODE_ENV;

		try {
			process.env.NODE_ENV = 'test';
			const moduleFixture: TestingModule = await Test.createTestingModule({
				imports: [AppModule],
			}).compile();

			app = moduleFixture.createNestApplication<NestExpressApplication>();
			configureApp(app);
			await app.init();

			process.env.NODE_ENV = 'production';
			const productionModule: TestingModule = await Test.createTestingModule({
				imports: [AppModule],
			}).compile();

			productionApp =
				productionModule.createNestApplication<NestExpressApplication>();
			configureApp(productionApp);
			await productionApp.init();
		} finally {
			if (originalNodeEnv === undefined) {
				delete process.env.NODE_ENV;
			} else {
				process.env.NODE_ENV = originalNodeEnv;
			}
		}
	});

	afterAll(async () => {
		if (productionApp) {
			await productionApp.close();
		}
		if (app) {
			await app.close();
		}
	});

	it.each([...LOCAL_ORIGINS, ...PRODUCTION_ORIGINS])(
		'allows the %s origin outside production with credentials',
		async (origin) => {
			const response = await preflight(app, origin).expect(204);

			expect(response.headers['access-control-allow-origin']).toBe(origin);
			expect(response.headers['access-control-allow-credentials']).toBe('true');
			expect(response.headers['access-control-allow-methods']).toBe(
				ALLOWED_METHODS,
			);
		},
	);

	it('does not emit CORS headers for an unknown origin', async () => {
		const response = await preflight(app, 'https://evil.example').expect(204);

		expect(response.headers['access-control-allow-origin']).toBeUndefined();
	});

	it.each(LOCAL_ORIGINS)(
		'rejects the %s origin when NODE_ENV is production',
		async (origin) => {
			const response = await preflight(productionApp, origin).expect(204);

			expect(response.headers['access-control-allow-origin']).toBeUndefined();
		},
	);

	it.each(PRODUCTION_ORIGINS)(
		'allows the %s origin when NODE_ENV is production',
		async (origin) => {
			const response = await preflight(productionApp, origin).expect(204);

			expect(response.headers['access-control-allow-origin']).toBe(origin);
			expect(response.headers['access-control-allow-credentials']).toBe('true');
			expect(response.headers['access-control-allow-methods']).toBe(
				ALLOWED_METHODS,
			);
		},
	);
});
