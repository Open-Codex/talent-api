import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { Prisma } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import type { QueryDeveloperDto } from './dto/query-developers.dto';
import { DeveloperService } from './developer.service';

interface FindManyArgs {
	where: Prisma.DeveloperWhereInput;
	skip: number;
	take: number;
	orderBy: { createdAt: 'desc' };
	select: Record<string, unknown>;
}

interface CountArgs {
	where: Prisma.DeveloperWhereInput;
}

interface FindUniqueArgs {
	where: { username?: string; id?: string };
	include: {
		skills: { include: { skill: true } };
		projects: true;
	};
}

interface DeveloperListRecord {
	id: string;
	username: string;
}

interface DeveloperProfileRecord {
	id: string;
	username: string;
	skills: unknown[];
	projects: unknown[];
}

interface UpdateDeveloperArgs {
	where: { id: string };
	data: Prisma.DeveloperUpdateInput;
}

interface DeveloperUpdatedRecord {
	id: string;
	avatarStyle: string;
	avatarSeed: string;
	status?: string;
}

describe('DeveloperService', () => {
	let service: DeveloperService;

	const prismaMock = {
		developer: {
			findMany: jest.fn<Promise<DeveloperListRecord[]>, [FindManyArgs]>(),
			count: jest.fn<Promise<number>, [CountArgs]>(),
			findUnique: jest.fn<
				Promise<DeveloperProfileRecord | null>,
				[FindUniqueArgs]
			>(),
			update: jest.fn<Promise<DeveloperUpdatedRecord>, [UpdateDeveloperArgs]>(),
		},
	};

	beforeEach(async () => {
		jest.resetAllMocks();

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				DeveloperService,
				{ provide: PrismaService, useValue: prismaMock },
			],
		}).compile();

		service = module.get<DeveloperService>(DeveloperService);
	});

	describe('findAll', () => {
		it('applies the default pagination and returns the meta envelope', async () => {
			prismaMock.developer.findMany.mockResolvedValue([]);
			prismaMock.developer.count.mockResolvedValue(25);

			const result = await service.findAll({});

			const findManyArgs = prismaMock.developer.findMany.mock.calls[0][0];

			expect(findManyArgs.skip).toBe(0);
			expect(findManyArgs.take).toBe(10);
			expect(findManyArgs.orderBy).toEqual({ createdAt: 'desc' });
			expect(findManyArgs.select).not.toHaveProperty('email');
			expect(findManyArgs.select).not.toHaveProperty('passwordHash');
			expect(prismaMock.developer.count).toHaveBeenCalledWith({ where: {} });
			expect(result).toEqual({
				data: [],
				meta: { total: 25, page: 1, lastPage: 3 },
			});
		});

		it('maps every filter into the Prisma where clause and paginates', async () => {
			const query: QueryDeveloperDto = {
				page: 2,
				limit: 5,
				stack: 'TypeScript, React',
				location: 'Buenos Aires',
				seniority: 'SENIOR',
				status: 'AVAILABLE',
				role: 'Frontend',
				remoteOk: true,
			};
			prismaMock.developer.findMany.mockResolvedValue([]);
			prismaMock.developer.count.mockResolvedValue(11);

			const result = await service.findAll(query);

			const findManyArgs = prismaMock.developer.findMany.mock.calls[0][0];

			expect(findManyArgs.where).toEqual({
				location: { contains: 'Buenos Aires', mode: 'insensitive' },
				seniority: 'SENIOR',
				status: 'AVAILABLE',
				skills: {
					some: {
						skill: {
							name: {
								in: ['TypeScript', 'React'],
								mode: 'insensitive',
							},
						},
					},
				},
				role: { contains: 'Frontend', mode: 'insensitive' },
				remoteOk: true,
			});
			expect(findManyArgs.skip).toBe(5);
			expect(findManyArgs.take).toBe(5);
			expect(result.meta).toEqual({ total: 11, page: 2, lastPage: 3 });
		});

		it('filters by remoteOk=false when explicitly requested', async () => {
			prismaMock.developer.findMany.mockResolvedValue([]);
			prismaMock.developer.count.mockResolvedValue(0);

			await service.findAll({ remoteOk: false });

			const findManyArgs = prismaMock.developer.findMany.mock.calls[0][0];

			expect(findManyArgs.where).toEqual({ remoteOk: false });
			expect(prismaMock.developer.count).toHaveBeenCalledWith({
				where: { remoteOk: false },
			});
		});
	});

	describe('findFeatured', () => {
		it('defaults to 6 featured developers and applies the requested limit', async () => {
			prismaMock.developer.findMany.mockResolvedValue([]);

			await service.findFeatured();
			await service.findFeatured(50);

			const defaultArgs = prismaMock.developer.findMany.mock.calls[0][0];
			const limitedArgs = prismaMock.developer.findMany.mock.calls[1][0];

			expect(defaultArgs.where).toEqual({ featured: true });
			expect(defaultArgs.take).toBe(6);
			expect(defaultArgs.orderBy).toEqual({ createdAt: 'desc' });
			expect(defaultArgs.select).not.toHaveProperty('email');
			expect(defaultArgs.select).not.toHaveProperty('passwordHash');
			expect(limitedArgs.take).toBe(50);
		});
	});

	describe('findByUsername', () => {
		it('returns the developer with skills and projects', async () => {
			const developer: DeveloperProfileRecord = {
				id: 'dev-1',
				username: 'ada',
				skills: [],
				projects: [],
			};
			prismaMock.developer.findUnique.mockResolvedValue(developer);

			const result = await service.findByUsername('ada');

			expect(prismaMock.developer.findUnique).toHaveBeenCalledWith({
				where: { username: 'ada' },
				include: {
					skills: { include: { skill: true } },
					projects: true,
				},
			});
			expect(result).toEqual(developer);
		});

		it('throws NotFoundException when the username does not exist', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(null);

			await expect(service.findByUsername('missing')).rejects.toBeInstanceOf(
				NotFoundException,
			);
			await expect(service.findByUsername('missing')).rejects.toThrow(
				'Developer not found',
			);
		});
	});

	describe('findMe', () => {
		it('returns the current developer with skills and projects', async () => {
			const developer: DeveloperProfileRecord = {
				id: 'dev-1',
				username: 'ada',
				skills: [],
				projects: [],
			};
			prismaMock.developer.findUnique.mockResolvedValue(developer);

			const result = await service.findMe('dev-1');

			expect(prismaMock.developer.findUnique).toHaveBeenCalledWith({
				where: { id: 'dev-1' },
				include: {
					skills: { include: { skill: true } },
					projects: true,
				},
			});
			expect(result).toEqual(developer);
		});

		it('throws NotFoundException when the developer does not exist', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(null);

			await expect(service.findMe('missing')).rejects.toBeInstanceOf(
				NotFoundException,
			);
			await expect(service.findMe('missing')).rejects.toThrow(
				'Developer not found',
			);
		});
	});

	describe('updateProfile', () => {
		it('persists avatarStyle and avatarSeed for the current developer', async () => {
			const updated: DeveloperUpdatedRecord = {
				id: 'dev-1',
				avatarStyle: 'GEOMETRIC',
				avatarSeed: 'custom-seed',
			};
			prismaMock.developer.update.mockResolvedValue(updated);

			const result = await service.updateProfile('dev-1', {
				avatarStyle: 'GEOMETRIC',
				avatarSeed: 'custom-seed',
			});

			expect(prismaMock.developer.update).toHaveBeenCalledWith({
				where: { id: 'dev-1' },
				data: { avatarStyle: 'GEOMETRIC', avatarSeed: 'custom-seed' },
			});
			expect(result).toEqual(updated);
		});

		it('persists the availability status for the current developer', async () => {
			const updated: DeveloperUpdatedRecord = {
				id: 'dev-1',
				avatarStyle: 'GEOMETRIC',
				avatarSeed: 'custom-seed',
				status: 'BUSY',
			};
			prismaMock.developer.update.mockResolvedValue(updated);

			const result = await service.updateProfile('dev-1', { status: 'BUSY' });

			expect(prismaMock.developer.update).toHaveBeenCalledWith({
				where: { id: 'dev-1' },
				data: { status: 'BUSY' },
			});
			expect(result).toEqual(updated);
		});

		it('forwards only the provided fields for a partial update', async () => {
			prismaMock.developer.update.mockResolvedValue({
				id: 'dev-1',
				avatarStyle: 'GEOMETRIC',
				avatarSeed: 'custom-seed',
			});

			await service.updateProfile('dev-1', { name: 'Ada Lovelace' });

			expect(prismaMock.developer.update).toHaveBeenCalledWith({
				where: { id: 'dev-1' },
				data: { name: 'Ada Lovelace' },
			});
		});
	});
});
