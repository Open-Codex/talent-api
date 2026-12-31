import { ConflictException, NotFoundException } from '@nestjs/common';
import { decryptToken } from 'src/common/crypto/token-cipher';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuthService } from '../auth.service';
import { GithubApiClient } from './github-api.client';
import type {
	GithubTokenPayload,
	GithubUserProfile,
} from './github-api.client';
import { GithubOAuthService } from './github-oauth.service';
import { GithubOAuthStateService } from './github-oauth-state.service';

const TEST_KEY_HEX =
	'0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

interface FindUniqueArgs {
	where: { githubId?: string; id?: string };
	select?: Record<string, boolean>;
}

interface UpdateArgs {
	where: { id: string };
	data: Record<string, unknown>;
}

interface UpdateManyArgs {
	where: {
		id: string;
		OR?: Array<{ githubId: string | null }>;
	};
	data: Record<string, unknown>;
}

const githubUser: GithubUserProfile = {
	id: 54321,
	login: 'probe-user',
	name: 'Probe User',
	email: null,
	avatarUrl: 'https://avatars.githubusercontent.com/u/1',
};

const tokenPayload: GithubTokenPayload = {
	accessToken: 'gho_probe_access',
	refreshToken: 'ghr_probe_refresh',
	expiresInSeconds: 3600,
};

describe('GithubOAuthService link race probes', () => {
	let service: GithubOAuthService;
	const findUnique = jest.fn<Promise<unknown>, [FindUniqueArgs]>();
	const update = jest.fn<Promise<unknown>, [UpdateArgs]>();
	const updateMany = jest.fn<Promise<{ count: number }>, [UpdateManyArgs]>();
	const originalEnv = { ...process.env };

	beforeEach(() => {
		jest.resetAllMocks();
		process.env.TOKEN_ENCRYPTION_KEY = TEST_KEY_HEX;
		const prisma = {
			developer: { findUnique, update, updateMany },
		} as unknown as PrismaService;

		service = new GithubOAuthService(
			prisma,
			{} as AuthService,
			new GithubOAuthStateService(),
			{} as GithubApiClient,
		);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	afterAll(() => {
		process.env = originalEnv;
	});

	it('S1 writes the full link atomically through a conditional updateMany predicate', async () => {
		const now = 1_800_000_000_000;
		jest.spyOn(Date, 'now').mockReturnValue(now);
		findUnique
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ id: 'user-1', githubId: null });
		updateMany.mockResolvedValue({ count: 1 });

		await expect(
			service.linkAccount('user-1', githubUser, tokenPayload),
		).resolves.toBeUndefined();

		expect(update).not.toHaveBeenCalled();
		expect(updateMany).toHaveBeenCalledTimes(1);
		const args = updateMany.mock.calls[0][0];
		expect(args.where).toEqual({
			id: 'user-1',
			OR: [{ githubId: null }, { githubId: '54321' }],
		});
		expect(args.data).toMatchObject({
			githubId: '54321',
			githubUsername: 'probe-user',
			githubLinkedAt: new Date(now),
			githubTokenExpiresAt: new Date(now + 3_600_000),
		});
		const access = String(args.data.githubAccessToken);
		const refresh = String(args.data.githubRefreshToken);
		expect(access).not.toBe('gho_probe_access');
		expect(refresh).not.toBe('ghr_probe_refresh');
		expect(decryptToken(access)).toBe('gho_probe_access');
		expect(decryptToken(refresh)).toBe('ghr_probe_refresh');
	});

	it('S1 allows an idempotent relink of the same githubId through the conditional predicate', async () => {
		findUnique
			.mockResolvedValueOnce({ id: 'user-1' })
			.mockResolvedValueOnce({ id: 'user-1', githubId: '54321' });
		updateMany.mockResolvedValue({ count: 1 });

		await expect(
			service.linkAccount('user-1', githubUser, tokenPayload),
		).resolves.toBeUndefined();

		expect(update).not.toHaveBeenCalled();
		expect(updateMany).toHaveBeenCalledTimes(1);
		expect(updateMany.mock.calls[0][0].where).toEqual({
			id: 'user-1',
			OR: [{ githubId: null }, { githubId: '54321' }],
		});
	});

	it('S1 rejects with a conflict after count === 0 without touching the winner', async () => {
		findUnique
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ id: 'user-1', githubId: null })
			.mockResolvedValueOnce({ id: 'user-1', githubId: '99999' });
		updateMany.mockResolvedValue({ count: 0 });

		const error = await service
			.linkAccount('user-1', githubUser, tokenPayload)
			.then(
				() => null,
				(caught: unknown) => caught,
			);

		expect(error).toBeInstanceOf(ConflictException);
		expect((error as ConflictException).getStatus()).toBe(409);
		expect((error as ConflictException).message).toBe(
			'A different GitHub account is already linked to this developer',
		);
		expect(update).not.toHaveBeenCalled();
		expect(updateMany).toHaveBeenCalledTimes(1);
	});

	it('S2 reports NotFoundException when the developer vanished before the conditional write', async () => {
		findUnique
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ id: 'user-1', githubId: null })
			.mockResolvedValueOnce(null);
		updateMany.mockResolvedValue({ count: 0 });

		const error = await service
			.linkAccount('user-1', githubUser, tokenPayload)
			.then(
				() => null,
				(caught: unknown) => caught,
			);

		expect(error).toBeInstanceOf(NotFoundException);
		expect((error as NotFoundException).message).toBe('Developer not found');
		expect(update).not.toHaveBeenCalled();
	});

	it('S2 maps a P2002 unique violation from the conditional write to github_taken', async () => {
		findUnique
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ id: 'user-1', githubId: null });
		updateMany.mockRejectedValue({ code: 'P2002' });

		const error = await service
			.linkAccount('user-1', githubUser, tokenPayload)
			.then(
				() => null,
				(caught: unknown) => caught,
			);

		expect(error).toBeInstanceOf(ConflictException);
		expect((error as ConflictException).getStatus()).toBe(409);
		expect((error as ConflictException).message).toBe(
			'GitHub account is already linked to another developer',
		);
	});

	it('S2 propagates non-unique write errors unchanged', async () => {
		const failure = new Error('database unavailable');
		findUnique
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ id: 'user-1', githubId: null });
		updateMany.mockRejectedValue(failure);

		await expect(
			service.linkAccount('user-1', githubUser, tokenPayload),
		).rejects.toBe(failure);
	});

	it('S2 rejects a missing developer before any conditional write', async () => {
		findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

		const error = await service
			.linkAccount('user-1', githubUser, tokenPayload)
			.then(
				() => null,
				(caught: unknown) => caught,
			);

		expect(error).toBeInstanceOf(NotFoundException);
		expect((error as NotFoundException).message).toBe('Developer not found');
		expect(update).not.toHaveBeenCalled();
		expect(updateMany).not.toHaveBeenCalled();
	});

	it('S2 rejects a GitHub id owned by another developer before any write', async () => {
		findUnique.mockResolvedValueOnce({ id: 'other-user' });

		const error = await service
			.linkAccount('user-1', githubUser, tokenPayload)
			.then(
				() => null,
				(caught: unknown) => caught,
			);

		expect(error).toBeInstanceOf(ConflictException);
		expect((error as ConflictException).message).toBe(
			'GitHub account is already linked to another developer',
		);
		expect(update).not.toHaveBeenCalled();
		expect(updateMany).not.toHaveBeenCalled();
	});

	it('S2 rejects linking a different GitHub account without writing', async () => {
		findUnique
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ id: 'user-1', githubId: '11111' });

		const error = await service
			.linkAccount('user-1', githubUser, tokenPayload)
			.then(
				() => null,
				(caught: unknown) => caught,
			);

		expect(error).toBeInstanceOf(ConflictException);
		expect((error as ConflictException).message).toBe(
			'A different GitHub account is already linked to this developer',
		);
		expect(update).not.toHaveBeenCalled();
		expect(updateMany).not.toHaveBeenCalled();
	});
});
