import { resolveCorsOrigins } from './app.setup';

const PRODUCTION_ORIGINS = [
	'https://opencodex.app',
	'https://cv.opencodex.app',
];
const DEVELOPMENT_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];

describe('resolveCorsOrigins', () => {
	const originalNodeEnv = process.env.NODE_ENV;

	afterEach(() => {
		if (originalNodeEnv === undefined) {
			delete process.env.NODE_ENV;
		} else {
			process.env.NODE_ENV = originalNodeEnv;
		}
	});

	it('allows only the production origins when NODE_ENV is production', () => {
		process.env.NODE_ENV = 'production';
		const origins = resolveCorsOrigins();

		expect(origins).toEqual(PRODUCTION_ORIGINS);
		expect(origins).not.toContain('http://localhost:3000');
		expect(origins).not.toContain('http://127.0.0.1:3000');
	});

	it.each(['development', 'test'])(
		'allows the local development origins when NODE_ENV is %p',
		(nodeEnv) => {
			expect(resolveCorsOrigins(nodeEnv)).toEqual([
				...PRODUCTION_ORIGINS,
				...DEVELOPMENT_ORIGINS,
			]);
		},
	);

	it('allows the local development origins when NODE_ENV is unset', () => {
		delete process.env.NODE_ENV;

		expect(resolveCorsOrigins()).toEqual([
			...PRODUCTION_ORIGINS,
			...DEVELOPMENT_ORIGINS,
		]);
	});
});
