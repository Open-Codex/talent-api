import { resolveTestDatabaseUrl } from './test-database';

// Runs before each test file is imported, so PrismaService always connects to
// the disposable test database instead of the DATABASE_URL loaded from .env.
process.env.DATABASE_URL = resolveTestDatabaseUrl();
