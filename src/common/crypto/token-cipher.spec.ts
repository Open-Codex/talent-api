import { decryptToken, encryptToken } from './token-cipher';

const TEST_KEY_HEX =
	'0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('token cipher', () => {
	const originalKey = process.env.TOKEN_ENCRYPTION_KEY;

	beforeEach(() => {
		process.env.TOKEN_ENCRYPTION_KEY = TEST_KEY_HEX;
	});

	afterAll(() => {
		if (originalKey === undefined) {
			delete process.env.TOKEN_ENCRYPTION_KEY;
		} else {
			process.env.TOKEN_ENCRYPTION_KEY = originalKey;
		}
	});

	it('encrypts and decrypts a token round-trip', () => {
		const encrypted = encryptToken('gho_secret_token');

		expect(encrypted).not.toContain('gho_secret_token');
		expect(encrypted.startsWith('v1:')).toBe(true);
		expect(decryptToken(encrypted)).toBe('gho_secret_token');
	});

	it('uses a random IV so the same plaintext yields different ciphertexts', () => {
		const first = encryptToken('same-token');
		const second = encryptToken('same-token');

		expect(first).not.toBe(second);
		expect(decryptToken(first)).toBe('same-token');
		expect(decryptToken(second)).toBe('same-token');
	});

	it('rejects tampered ciphertexts', () => {
		const encrypted = encryptToken('gho_secret_token');
		const parts = encrypted.split(':');
		const tamperedData = `${parts[3].slice(0, -2)}AA`;

		expect(() =>
			decryptToken([parts[0], parts[1], parts[2], tamperedData].join(':')),
		).toThrow();
	});

	it('rejects malformed payloads', () => {
		expect(() => decryptToken('not-encrypted')).toThrow();
	});

	it('fails closed when the key is missing or has the wrong length', () => {
		delete process.env.TOKEN_ENCRYPTION_KEY;
		expect(() => encryptToken('token')).toThrow('TOKEN_ENCRYPTION_KEY');

		process.env.TOKEN_ENCRYPTION_KEY = 'short';
		expect(() => encryptToken('token')).toThrow('TOKEN_ENCRYPTION_KEY');
	});
});
