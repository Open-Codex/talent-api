import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { setTimeout as delay } from 'node:timers/promises';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';

interface ExpressInstance {
	get(setting: string): unknown;
}

describe('Rate limiting (e2e)', () => {
	let app: NestExpressApplication;

	const endpoint = '/api/v1';
	const firstClient = '203.0.113.10';
	const secondClient = '203.0.113.11';
	const thirdClient = '203.0.113.12';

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

	it('trusts only loopback proxies for X-Forwarded-For', () => {
		const instance = app.getHttpAdapter().getInstance() as ExpressInstance;
		const trust = instance.get('trust proxy fn') as (
			address: string,
			index: number,
		) => boolean;

		expect(trust('127.0.0.1', 0)).toBe(true);
		expect(trust('::1', 0)).toBe(true);
		expect(trust('192.0.2.10', 0)).toBe(false);
		expect(trust('203.0.113.10', 0)).toBe(false);
	});

	it('allows 20 requests per minute per client IP and rejects the 21st with 429', async () => {
		for (let attempt = 1; attempt <= 20; attempt += 1) {
			const response = await request(app.getHttpServer())
				.get(endpoint)
				.set('X-Forwarded-For', firstClient)
				.expect(200);

			expect(response.headers['x-ratelimit-limit']).toBe('20');
			expect(response.headers['x-ratelimit-remaining']).toBe(
				String(20 - attempt),
			);

			if (attempt === 1) {
				const reset = Number(response.headers['x-ratelimit-reset']);
				expect(reset).toBeGreaterThanOrEqual(59);
				expect(reset).toBeLessThanOrEqual(60);
			}
		}

		// The previous 60 ms window would already have expired here; a 1 minute
		// window must keep the counter active.
		await delay(100);

		const blocked = await request(app.getHttpServer())
			.get(endpoint)
			.set('X-Forwarded-For', firstClient)
			.expect(429);

		expect(blocked.body).toMatchObject({ statusCode: 429 });

		const retryAfter = Number(blocked.headers['retry-after']);
		expect(Number.isInteger(retryAfter)).toBe(true);
		expect(retryAfter).toBeGreaterThan(0);
		expect(retryAfter).toBeLessThanOrEqual(60);

		const otherClient = await request(app.getHttpServer())
			.get(endpoint)
			.set('X-Forwarded-For', secondClient)
			.expect(200);

		expect(otherClient.headers['x-ratelimit-limit']).toBe('20');
		expect(otherClient.headers['x-ratelimit-remaining']).toBe('19');
	});

	it('isolates route handlers and ignores leftmost spoofed X-Forwarded-For values', async () => {
		for (let attempt = 1; attempt <= 20; attempt += 1) {
			await request(app.getHttpServer())
				.get(endpoint)
				.set('X-Forwarded-For', thirdClient)
				.expect(200);
		}

		await request(app.getHttpServer())
			.get(endpoint)
			.set('X-Forwarded-For', thirdClient)
			.expect(429);

		await request(app.getHttpServer())
			.get(endpoint)
			.set('X-Forwarded-For', `198.51.100.7, ${thirdClient}`)
			.expect(429);

		const otherHandler = await request(app.getHttpServer())
			.get('/api/v1/developer/me')
			.set('X-Forwarded-For', thirdClient)
			.expect(401);

		expect(otherHandler.headers['x-ratelimit-remaining']).toBe('19');
	});
});
