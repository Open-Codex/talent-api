import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const VERSION = 'v1';

function getKey(): Buffer {
	const raw = process.env.TOKEN_ENCRYPTION_KEY?.trim();

	if (!raw) {
		throw new Error('TOKEN_ENCRYPTION_KEY is not configured');
	}

	const key = /^[0-9a-fA-F]{64}$/.test(raw)
		? Buffer.from(raw, 'hex')
		: Buffer.from(raw, 'base64');

	if (key.length !== 32) {
		throw new Error('TOKEN_ENCRYPTION_KEY must decode to 32 bytes');
	}

	return key;
}

/**
 * Encrypts an OAuth token with AES-256-GCM. The stored format is
 * `v1:<iv>:<authTag>:<ciphertext>` (base64url), so a future key or algorithm
 * change can be rolled out by version.
 */
export function encryptToken(plaintext: string): string {
	const iv = randomBytes(IV_LENGTH);
	const cipher = createCipheriv(ALGORITHM, getKey(), iv);
	const ciphertext = Buffer.concat([
		cipher.update(plaintext, 'utf8'),
		cipher.final(),
	]);
	const authTag = cipher.getAuthTag();

	return [
		VERSION,
		iv.toString('base64url'),
		authTag.toString('base64url'),
		ciphertext.toString('base64url'),
	].join(':');
}

export function decryptToken(encrypted: string): string {
	const [version, ivEncoded, tagEncoded, dataEncoded] = encrypted.split(':');

	if (version !== VERSION || !ivEncoded || !tagEncoded || !dataEncoded) {
		throw new Error('Invalid encrypted token');
	}

	const decipher = createDecipheriv(
		ALGORITHM,
		getKey(),
		Buffer.from(ivEncoded, 'base64url'),
	);
	decipher.setAuthTag(Buffer.from(tagEncoded, 'base64url'));

	return Buffer.concat([
		decipher.update(Buffer.from(dataEncoded, 'base64url')),
		decipher.final(),
	]).toString('utf8');
}
