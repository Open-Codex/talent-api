import { execFileSync } from 'node:child_process';
import {
	E2E_SEED_ADMIN_EMAIL,
	E2E_SEED_ADMIN_PASSWORD,
} from './seed-constants';
import { resolveTestDatabaseUrl } from './test-database';

/**
 * Prepares the disposable database before the e2e suite: applies migrations
 * and runs the idempotent seed. `setup-env.ts` points DATABASE_URL at the test
 * database inside every worker before the application modules are imported.
 */
export default function globalSetup(): void {
	const databaseUrl = resolveTestDatabaseUrl();

	const env = {
		...process.env,
		DATABASE_URL: databaseUrl,
		NODE_ENV: 'test',
		SEED_ADMIN_EMAIL: E2E_SEED_ADMIN_EMAIL,
		SEED_ADMIN_PASSWORD: E2E_SEED_ADMIN_PASSWORD,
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
