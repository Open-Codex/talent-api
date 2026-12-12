import type { JwtPayload } from '../interfaces/jwt-payload.interface';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
	const originalSecret = process.env.JWT_SECRET_KEY;

	beforeAll(() => {
		process.env.JWT_SECRET_KEY = 'test-secret';
	});

	afterAll(() => {
		if (originalSecret === undefined) {
			delete process.env.JWT_SECRET_KEY;
			return;
		}

		process.env.JWT_SECRET_KEY = originalSecret;
	});

	it('maps the JWT payload to the authenticated user', () => {
		const strategy = new JwtStrategy();
		const payload: JwtPayload = {
			sub: 'user-1',
			email: 'ada@example.com',
			systemRole: 'ADMIN',
		};

		expect(strategy.validate(payload)).toEqual({
			userId: 'user-1',
			email: 'ada@example.com',
			systemRole: 'ADMIN',
		});
	});
});
