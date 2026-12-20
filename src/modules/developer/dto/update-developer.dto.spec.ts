import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { UpdateDeveloperDto } from './update-developer.dto';

const validationErrors = async (
	payload: Record<string, unknown>,
): Promise<ValidationError[]> =>
	validate(plainToInstance(UpdateDeveloperDto, payload));

const errorFor = (
	errors: ValidationError[],
	property: string,
): ValidationError | undefined =>
	errors.find((error) => error.property === property);

const urlFields = [
	'githubUrl',
	'linkedinUrl',
	'twitterUrl',
	'portfolioUrl',
] as const;

describe('UpdateDeveloperDto', () => {
	it('accepts a bio of exactly 500 characters and rejects a longer one', async () => {
		expect(await validationErrors({ bio: 'a'.repeat(500) })).toHaveLength(0);

		const errors = await validationErrors({ bio: 'a'.repeat(501) });
		const bioError = errorFor(errors, 'bio');

		expect(bioError?.constraints?.maxLength).toContain('500');
	});

	it('accepts valid URLs, rejects invalid ones and allows null to clear them', async () => {
		const valid = await validationErrors({
			githubUrl: 'https://github.com/jane-doe',
			linkedinUrl: 'https://www.linkedin.com/in/jane-doe',
			twitterUrl: 'https://x.com/jane_doe',
			portfolioUrl: 'https://jane.dev',
		});
		expect(valid).toHaveLength(0);

		for (const field of urlFields) {
			for (const value of ['not a valid url', '']) {
				const errors = await validationErrors({ [field]: value });
				const error = errorFor(errors, field);

				expect(error?.constraints?.isUrl).toContain('URL');
			}
		}

		const cleared = await validationErrors({
			githubUrl: null,
			linkedinUrl: null,
			twitterUrl: null,
			portfolioUrl: null,
		});
		expect(cleared).toHaveLength(0);
	});

	it('rejects empty, null and whitespace-only names while allowing partial updates without it', async () => {
		const emptyErrors = await validationErrors({ name: '' });
		expect(errorFor(emptyErrors, 'name')?.constraints?.isNotEmpty).toContain(
			'name',
		);

		const nullErrors = await validationErrors({ name: null });
		expect(errorFor(nullErrors, 'name')?.constraints?.isString).toContain(
			'string',
		);

		const blankErrors = await validationErrors({ name: '   ' });
		expect(errorFor(blankErrors, 'name')?.constraints?.matches).toContain(
			'blank',
		);

		expect(await validationErrors({ name: 'Ada Lovelace' })).toHaveLength(0);
		expect(await validationErrors({})).toHaveLength(0);
	});

	it('accepts valid availability statuses and rejects invalid values', async () => {
		for (const status of ['AVAILABLE', 'BUSY', 'UNAVAILABLE']) {
			expect(await validationErrors({ status })).toHaveLength(0);
		}

		for (const status of ['ON_VACATION', 'available', '', null]) {
			const errors = await validationErrors({ status });

			expect(errorFor(errors, 'status')?.constraints?.isEnum).toContain(
				'status',
			);
		}

		expect(await validationErrors({})).toHaveLength(0);
	});
});
