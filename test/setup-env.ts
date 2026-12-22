import { resolveTestDatabaseUrl } from './test-database';

// Runs before each test file is imported, so PrismaService always connects to
// the disposable test database instead of the DATABASE_URL loaded from .env.
process.env.DATABASE_URL = resolveTestDatabaseUrl();

// Self-contained GitHub OAuth test configuration (the provider is mocked).
process.env.TOKEN_ENCRYPTION_KEY ??=
	'0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.GITHUB_CLIENT_ID ??= 'test-github-client-id';
process.env.GITHUB_CLIENT_SECRET ??= 'test-github-client-secret';
process.env.GITHUB_CALLBACK_URL ??=
	'http://localhost:5000/api/v1/auth/github/callback';
process.env.FRONTEND_URL ??= 'http://localhost:3000';
