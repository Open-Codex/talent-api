import { ServiceUnavailableException } from '@nestjs/common';

export interface GithubOAuthConfig {
	clientId: string;
	clientSecret: string;
	callbackUrl: string;
	frontendUrl: string;
}

/**
 * Frontend base URL used for OAuth redirects. Production defaults to the live
 * site; local development and tests default to the local Next.js server.
 */
export function resolveFrontendUrl(
	nodeEnv: string | undefined = process.env.NODE_ENV,
	configured: string | undefined = process.env.FRONTEND_URL,
): string {
	const value = configured?.trim();

	if (value) {
		return value.replace(/\/$/, '');
	}

	return nodeEnv === 'production'
		? 'https://opencodex.app'
		: 'http://localhost:3000';
}

export function getGithubOAuthConfig(): GithubOAuthConfig | null {
	const clientId = process.env.GITHUB_CLIENT_ID?.trim();
	const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
	const callbackUrl = process.env.GITHUB_CALLBACK_URL?.trim();

	if (!clientId || !clientSecret || !callbackUrl) {
		return null;
	}

	return {
		clientId,
		clientSecret,
		callbackUrl,
		frontendUrl: resolveFrontendUrl(),
	};
}

export function requireGithubOAuthConfig(): GithubOAuthConfig {
	const config = getGithubOAuthConfig();

	if (!config) {
		throw new ServiceUnavailableException('GitHub OAuth is not configured');
	}

	return config;
}
