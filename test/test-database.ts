import 'dotenv/config';

const TEST_DATABASE_ENV = 'TEST_DATABASE_URL';

function normalize(databaseUrl: string): string {
	try {
		const parsed = new URL(databaseUrl);
		const database = parsed.pathname.replace(/^\//, '');

		return `${parsed.hostname}:${parsed.port}/${database}`;
	} catch {
		return databaseUrl;
	}
}

/**
 * Resolves the disposable database used by the e2e suite.
 *
 * Fails closed so a misconfigured environment can never point the suite at the
 * development or production database.
 */
export function resolveTestDatabaseUrl(): string {
	const testDatabaseUrl = process.env[TEST_DATABASE_ENV]?.trim();

	if (!testDatabaseUrl) {
		throw new Error(
			`${TEST_DATABASE_ENV} is required to run the e2e suite. Start the disposable database with "pnpm test:e2e:db:up" or provide an isolated test database URL.`,
		);
	}

	if (process.env.NODE_ENV === 'production') {
		throw new Error('Refusing to run the e2e suite with NODE_ENV=production.');
	}

	const devDatabaseUrl = process.env.DATABASE_URL?.trim();

	if (
		devDatabaseUrl &&
		normalize(devDatabaseUrl) === normalize(testDatabaseUrl)
	) {
		throw new Error(
			`Refusing to run the e2e suite: ${TEST_DATABASE_ENV} points to the same database as DATABASE_URL.`,
		);
	}

	return testDatabaseUrl;
}
