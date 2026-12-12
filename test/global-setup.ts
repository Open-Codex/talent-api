import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { E2E_SEED_ADMIN_EMAIL, E2E_SEED_PASSWORD } from './seed-constants';
import { resolveTestDatabaseUrl } from './test-database';

const TEST_DIRECTORY = join(process.cwd(), 'test');
const E2E_SPEC_SUFFIX = '.e2e-spec.ts';
const FOCUSED_TEST_PATTERN = /\.only\s*\(|\b(?:fit|fdescribe)\s*\(/;

/**
 * Jest has no `forbidOnly` option, so a committed `.only` would silently
 * narrow the suite. Fail before touching the database instead.
 */
function assertNoFocusedTests(): void {
	for (const file of readdirSync(TEST_DIRECTORY)) {
		if (!file.endsWith(E2E_SPEC_SUFFIX)) {
			continue;
		}

		const source = readFileSync(join(TEST_DIRECTORY, file), 'utf8');

		if (FOCUSED_TEST_PATTERN.test(source)) {
			throw new Error(
				`Refusing to run the e2e suite: ${file} contains a focused test (.only/fit/fdescribe).`,
			);
		}
	}
}

/**
 * Prepares the disposable database before the e2e suite: applies migrations
 * and runs the idempotent seed. `setup-env.ts` points DATABASE_URL at the test
 * database inside every worker before the application modules are imported.
 */
export default function globalSetup(): void {
	assertNoFocusedTests();

	const databaseUrl = resolveTestDatabaseUrl();

	const env = {
		...process.env,
		DATABASE_URL: databaseUrl,
		NODE_ENV: 'test',
		SEED_ADMIN_EMAIL: E2E_SEED_ADMIN_EMAIL,
		SEED_ADMIN_PASSWORD: E2E_SEED_PASSWORD,
	};

	execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
		env,
		stdio: 'inherit',
	});
	execFileSync('pnpm', ['exec', 'ts-node', 'prisma/seed.ts'], {
		env,
		stdio: 'inherit',
	});
}
