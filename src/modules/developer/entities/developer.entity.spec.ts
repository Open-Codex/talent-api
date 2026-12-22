import { plainToInstance } from 'class-transformer';
import { DeveloperEntity, DeveloperPublicEntity } from './developer.entity';

const profile = {
	email: 'ada@example.com',
	passwordHash: 'hashed-password',
	username: 'ada',
	githubId: '12345',
	githubUsername: 'octocat',
	githubAccessToken: 'encrypted-access',
	githubRefreshToken: 'encrypted-refresh',
	githubLinked: true,
};

function toJson(value: unknown): Record<string, unknown> {
	return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

describe('developer entities', () => {
	it('excludes email, passwordHash and GitHub link data from the public entity', () => {
		const serialized = toJson(
			plainToInstance(DeveloperPublicEntity, profile, {
				excludeExtraneousValues: true,
			}),
		);

		expect(serialized).not.toHaveProperty('email');
		expect(serialized).not.toHaveProperty('passwordHash');
		expect(serialized).not.toHaveProperty('githubLinked');
		expect(serialized).not.toHaveProperty('githubUsername');
		expect(serialized).not.toHaveProperty('githubId');
		expect(serialized).not.toHaveProperty('githubAccessToken');
		expect(serialized).not.toHaveProperty('githubRefreshToken');
		expect(serialized.username).toBe('ada');
	});

	it('keeps email and the GitHub link status on the own entity while excluding secrets', () => {
		const serialized = toJson(
			plainToInstance(DeveloperEntity, profile, {
				excludeExtraneousValues: true,
			}),
		);

		expect(serialized.email).toBe('ada@example.com');
		expect(serialized.githubLinked).toBe(true);
		expect(serialized.githubUsername).toBe('octocat');
		expect(serialized).not.toHaveProperty('passwordHash');
		expect(serialized).not.toHaveProperty('githubId');
		expect(serialized).not.toHaveProperty('githubAccessToken');
		expect(serialized).not.toHaveProperty('githubRefreshToken');
	});
});
