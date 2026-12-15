import { resolveCorsOrigins } from './app.setup';

const PRODUCTION_ORIGINS = [
	'https://opencodex.app',
	'https://cv.opencodex.app',
];
const DEVELOPMENT_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];

describe('resolveCorsOrigins', () => {
	it('allows only the production origins when NODE_ENV is production', () => {
		const origins = resolveCorsOrigins('production');

		expect(origins).toEqual(PRODUCTION_ORIGINS);
		expect(origins).not.toContain('http://localhost:3000');
		expect(origins).not.toContain('http://127.0.0.1:3000');
	});

	it.each(['development', 'test', undefined])(
		'allows the local development origins when NODE_ENV is %p',
		(nodeEnv) => {
			expect(resolveCorsOrigins(nodeEnv)).toEqual([
				...PRODUCTION_ORIGINS,
				...DEVELOPMENT_ORIGINS,
			]);
		},
	);
});
