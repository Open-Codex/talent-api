import { GithubOAuthStateService } from './github-oauth-state.service';

const TEST_JWT_SECRET = 'test-jwt-secret-for-state';

describe('GithubOAuthStateService', () => {
	let service: GithubOAuthStateService;
	const originalSecret = process.env.JWT_SECRET_KEY;

	beforeEach(() => {
		process.env.JWT_SECRET_KEY = TEST_JWT_SECRET;
		service = new GithubOAuthStateService();
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	afterAll(() => {
		if (originalSecret === undefined) {
			delete process.env.JWT_SECRET_KEY;
		} else {
			process.env.JWT_SECRET_KEY = originalSecret;
		}
	});

	it('signs and verifies a login state with its nonce', () => {
		const { state, nonce } = service.createState('login');

		expect(service.verifyState(state)).toMatchObject({
			purpose: 'login',
			nonce,
		});
	});

	it('signs and verifies a link state bound to a user id', () => {
		const { state } = service.createState('link', 'user-123');

		expect(service.verifyState(state)).toMatchObject({
			purpose: 'link',
			sub: 'user-123',
		});
	});

	it('rejects tampered, malformed, and expired states', () => {
		const { state } = service.createState('login');
		const tampered = `${state.slice(0, -2)}xx`;

		expect(service.verifyState(tampered)).toBeNull();
		expect(service.verifyState('not-a-state')).toBeNull();

		const now = 1_800_000_000_000;
		jest.spyOn(Date, 'now').mockReturnValue(now);
		const expired = service.createState('login').state;

		jest.spyOn(Date, 'now').mockReturnValue(now + 11 * 60 * 1000);
		expect(service.verifyState(expired)).toBeNull();
	});

	it('keeps exchange codes separate from state tokens', () => {
		const { state } = service.createState('login');
		const exchangeCode = service.createExchangeCode('user-123');

		expect(service.verifyState(exchangeCode)).toBeNull();
		expect(service.verifyExchangeCode(state)).toBeNull();
		const verified = service.verifyExchangeCode(exchangeCode);
		expect(verified?.userId).toBe('user-123');
		expect(typeof verified?.nonce).toBe('string');
		expect(verified?.expiresAt).toBeInstanceOf(Date);
	});

	it('rejects expired exchange codes', () => {
		const now = 1_800_000_000_000;
		jest.spyOn(Date, 'now').mockReturnValue(now);
		const exchangeCode = service.createExchangeCode('user-123');

		jest.spyOn(Date, 'now').mockReturnValue(now + 61 * 1000);
		expect(service.verifyExchangeCode(exchangeCode)).toBeNull();
	});
});
