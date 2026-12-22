import { Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type GithubOAuthStatePurpose = 'login' | 'link';

export interface GithubOAuthStatePayload {
	purpose: GithubOAuthStatePurpose;
	sub?: string;
	nonce: string;
	exp: number;
}

export interface GithubExchangeCodePayload {
	purpose: 'exchange';
	sub: string;
	nonce: string;
	exp: number;
}

export interface VerifiedGithubExchangeCode {
	userId: string;
	nonce: string;
	expiresAt: Date;
}

const STATE_TTL_SECONDS = 10 * 60;
const EXCHANGE_CODE_TTL_SECONDS = 60;
const STATE_CONTEXT = 'github-oauth-state';
const EXCHANGE_CONTEXT = 'github-oauth-exchange';

/**
 * Signs and verifies the OAuth `state` and the short-lived redirect exchange
 * code. Both use HMAC-SHA256 with keys derived from `JWT_SECRET_KEY` through
 * domain-separated contexts, so an app JWT can never be replayed as a state or
 * exchange code (and vice versa).
 */
@Injectable()
export class GithubOAuthStateService {
	createNonce(): string {
		return randomBytes(16).toString('base64url');
	}

	createState(purpose: 'login'): { state: string; nonce: string };
	createState(purpose: 'link', sub: string): { state: string; nonce: string };
	createState(
		purpose: GithubOAuthStatePurpose,
		sub?: string,
	): { state: string; nonce: string } {
		const nonce = this.createNonce();
		const exp = Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS;
		const payload: GithubOAuthStatePayload =
			sub === undefined
				? { purpose, nonce, exp }
				: { purpose, sub, nonce, exp };

		return { state: this.sign(payload, STATE_CONTEXT), nonce };
	}

	verifyState(state: string): GithubOAuthStatePayload | null {
		const payload = this.verify<GithubOAuthStatePayload>(state, STATE_CONTEXT);

		if (!payload) {
			return null;
		}

		if (payload.purpose !== 'login' && payload.purpose !== 'link') {
			return null;
		}

		if (typeof payload.nonce !== 'string' || payload.nonce.length === 0) {
			return null;
		}

		if (!this.isFresh(payload.exp)) {
			return null;
		}

		if (
			payload.purpose === 'link' &&
			(typeof payload.sub !== 'string' || payload.sub.length === 0)
		) {
			return null;
		}

		return payload;
	}

	createExchangeCode(userId: string): string {
		const payload: GithubExchangeCodePayload = {
			purpose: 'exchange',
			sub: userId,
			nonce: this.createNonce(),
			exp: Math.floor(Date.now() / 1000) + EXCHANGE_CODE_TTL_SECONDS,
		};

		return this.sign(payload, EXCHANGE_CONTEXT);
	}

	verifyExchangeCode(code: string): VerifiedGithubExchangeCode | null {
		const payload = this.verify<GithubExchangeCodePayload>(
			code,
			EXCHANGE_CONTEXT,
		);

		if (
			!payload ||
			payload.purpose !== 'exchange' ||
			typeof payload.sub !== 'string' ||
			payload.sub.length === 0 ||
			typeof payload.nonce !== 'string' ||
			payload.nonce.length === 0 ||
			!this.isFresh(payload.exp)
		) {
			return null;
		}

		return {
			userId: payload.sub,
			nonce: payload.nonce,
			expiresAt: new Date(payload.exp * 1000),
		};
	}

	private isFresh(exp: unknown): boolean {
		return typeof exp === 'number' && exp > Math.floor(Date.now() / 1000);
	}

	private sign(payload: object, context: string): string {
		const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
			'base64url',
		);

		return `${encoded}.${this.signature(encoded, context)}`;
	}

	private verify<T>(token: string, context: string): T | null {
		const [encoded, signature] = token.split('.');

		if (!encoded || !signature) {
			return null;
		}

		const expected = this.signature(encoded, context);
		const providedBuffer = Buffer.from(signature, 'utf8');
		const expectedBuffer = Buffer.from(expected, 'utf8');

		if (
			providedBuffer.length !== expectedBuffer.length ||
			!timingSafeEqual(providedBuffer, expectedBuffer)
		) {
			return null;
		}

		try {
			return JSON.parse(
				Buffer.from(encoded, 'base64url').toString('utf8'),
			) as T;
		} catch {
			return null;
		}
	}

	private signature(encoded: string, context: string): string {
		const secret = process.env.JWT_SECRET_KEY;

		if (!secret) {
			throw new Error('JWT_SECRET_KEY is not configured');
		}

		const key = createHmac('sha256', secret).update(context).digest();

		return createHmac('sha256', key).update(encoded).digest('base64url');
	}
}
