import { plainToInstance } from 'class-transformer';
import { DeveloperEntity, DeveloperPublicEntity } from './developer.entity';

const profile = {
	email: 'ada@example.com',
	passwordHash: 'hashed-password',
	username: 'ada',
};

function toJson(value: unknown): Record<string, unknown> {
	return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

describe('developer entities', () => {
	it('excludes email and passwordHash from the public entity', () => {
		const serialized = toJson(
			plainToInstance(DeveloperPublicEntity, profile, {
				excludeExtraneousValues: true,
			}),
		);

		expect(serialized).not.toHaveProperty('email');
		expect(serialized).not.toHaveProperty('passwordHash');
		expect(serialized.username).toBe('ada');
	});

	it('keeps email on the own entity while excluding passwordHash', () => {
		const serialized = toJson(
			plainToInstance(DeveloperEntity, profile, {
				excludeExtraneousValues: true,
			}),
		);

		expect(serialized.email).toBe('ada@example.com');
		expect(serialized).not.toHaveProperty('passwordHash');
	});
});
