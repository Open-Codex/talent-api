import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { RegisterDto } from './register.dto';

const validPayload = {
	email: 'ada@example.com',
	password: 'secret123',
	name: 'Ada Lovelace',
	username: 'ada',
	seniority: 'JUNIOR',
	role: 'Frontend Developer',
};

const validationErrors = async (
	payload: Record<string, unknown>,
): Promise<ValidationError[]> =>
	validate(plainToInstance(RegisterDto, payload));

describe('RegisterDto', () => {
	it('accepts a valid registration payload', async () => {
		expect(await validationErrors(validPayload)).toHaveLength(0);
	});

	it('rejects an empty name or username', async () => {
		for (const field of ['name', 'username'] as const) {
			const errors = await validationErrors({ ...validPayload, [field]: '' });
			const error = errors.find((candidate) => candidate.property === field);

			expect(error?.constraints?.isNotEmpty).toContain('should not be empty');
		}
	});
});
