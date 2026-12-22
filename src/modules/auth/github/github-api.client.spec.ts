import { GithubApiClient } from './github-api.client';

const originalEnv = { ...process.env };

function jsonResponse(body: unknown, status = 200): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: jest.fn().mockResolvedValue(body),
	} as unknown as Response;
}

describe('GithubApiClient', () => {
	let client: GithubApiClient;
	let fetchMock: jest.Mock;

	beforeEach(() => {
		process.env.GITHUB_CLIENT_ID = 'client-id';
		process.env.GITHUB_CLIENT_SECRET = 'client-secret';
		process.env.GITHUB_CALLBACK_URL =
			'http://localhost:5000/api/v1/auth/github/callback';
		fetchMock = jest.fn();
		global.fetch = fetchMock;
		client = new GithubApiClient();
	});

	afterAll(() => {
		process.env = originalEnv;
	});

	it('exchanges the authorization code for a token', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				access_token: 'gho_access',
				token_type: 'bearer',
				scope: '',
				expires_in: 28800,
				refresh_token: 'ghr_refresh',
			}),
		);

		const result = await client.exchangeCode('code-123');

		expect(result).toEqual({
			accessToken: 'gho_access',
			refreshToken: 'ghr_refresh',
			expiresInSeconds: 28800,
			scope: '',
			tokenType: 'bearer',
		});
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('https://github.com/login/oauth/access_token');
		expect(init.method).toBe('POST');
		expect(init.headers).toMatchObject({
			Accept: 'application/json',
			'Content-Type': 'application/json',
		});
		expect(JSON.parse(init.body as string)).toEqual({
			client_id: 'client-id',
			client_secret: 'client-secret',
			code: 'code-123',
			redirect_uri: 'http://localhost:5000/api/v1/auth/github/callback',
		});
	});

	it('throws a sanitized error when GitHub rejects the code', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				error: 'bad_verification_code',
				error_description: 'The code passed is incorrect or expired.',
			}),
		);

		await expect(client.exchangeCode('bad-code')).rejects.toThrow(
			'GitHub token exchange failed',
		);
	});

	it('throws when the token response is not ok', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 500));

		await expect(client.exchangeCode('code-123')).rejects.toThrow(
			'GitHub token exchange failed',
		);
	});

	it('fetches the GitHub user with bearer auth and a user agent', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				id: 12345,
				login: 'octocat',
				name: 'The Octocat',
				email: null,
				avatar_url: 'https://avatars.githubusercontent.com/u/1',
			}),
		);

		const user = await client.getUser('gho_access');

		expect(user).toEqual({
			id: 12345,
			login: 'octocat',
			name: 'The Octocat',
			email: null,
			avatarUrl: 'https://avatars.githubusercontent.com/u/1',
		});
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('https://api.github.com/user');
		expect(init.headers).toMatchObject({
			Authorization: 'Bearer gho_access',
			Accept: 'application/vnd.github+json',
			'User-Agent': 'opencodex-talent-api',
		});
	});

	it('throws when the GitHub user request fails or is malformed', async () => {
		fetchMock.mockResolvedValueOnce(jsonResponse({}, 401));
		await expect(client.getUser('token')).rejects.toThrow(
			'GitHub user request failed',
		);

		fetchMock.mockResolvedValueOnce(jsonResponse({ login: 'no-id' }));
		await expect(client.getUser('token')).rejects.toThrow(
			'GitHub user request failed',
		);
	});
});
