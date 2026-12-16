import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { SkillCategory } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { SkillService } from './skill.service';

interface SkillRecord {
	id: string;
	name: string;
	category: SkillCategory;
}

interface FindUniqueArgs {
	where: { name: string };
}

interface CreateArgs {
	data: { name: string; category: SkillCategory };
}

interface FindManyArgs {
	where: { name: { in: string[]; mode: 'insensitive' } };
}

interface DeleteManyArgs {
	where: { developerId: string };
}

interface CreateManyArgs {
	data: Array<{ developerId: string; skillId: string }>;
}

interface DeveloperSkillTransaction {
	developerSkill: {
		deleteMany: (args: DeleteManyArgs) => Promise<{ count: number }>;
		createMany: (args: CreateManyArgs) => Promise<{ count: number }>;
	};
}

type TransactionCallback = (tx: DeveloperSkillTransaction) => Promise<unknown>;

describe('SkillService', () => {
	let service: SkillService;

	const transactionMock = {
		developerSkill: {
			deleteMany: jest.fn<Promise<{ count: number }>, [DeleteManyArgs]>(),
			createMany: jest.fn<Promise<{ count: number }>, [CreateManyArgs]>(),
		},
	};

	const prismaMock = {
		skill: {
			findUnique: jest.fn<Promise<SkillRecord | null>, [FindUniqueArgs]>(),
			create: jest.fn<Promise<SkillRecord>, [CreateArgs]>(),
			findMany: jest.fn<Promise<SkillRecord[]>, [FindManyArgs]>(),
		},
		$transaction: jest.fn<Promise<unknown>, [TransactionCallback]>(),
	};

	beforeEach(async () => {
		jest.resetAllMocks();
		prismaMock.$transaction.mockImplementation((callback) =>
			callback(transactionMock),
		);

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				SkillService,
				{ provide: PrismaService, useValue: prismaMock },
			],
		}).compile();

		service = module.get<SkillService>(SkillService);
	});

	describe('createSkill', () => {
		it('creates the skill with a normalized lowercase name', async () => {
			const created: SkillRecord = {
				id: 'skill-1',
				name: 'typescript',
				category: 'LANGUAGE',
			};
			prismaMock.skill.findUnique.mockResolvedValue(null);
			prismaMock.skill.create.mockResolvedValue(created);

			const result = await service.createSkill({
				name: 'TypeScript',
				category: 'LANGUAGE',
			});

			expect(prismaMock.skill.create).toHaveBeenCalledWith({
				data: { name: 'typescript', category: 'LANGUAGE' },
			});
			expect(result).toEqual(created);
		});

		it('rejects a skill that already exists', async () => {
			prismaMock.skill.findUnique.mockResolvedValue({
				id: 'skill-1',
				name: 'typescript',
				category: 'LANGUAGE',
			});

			await expect(
				service.createSkill({ name: 'typescript', category: 'LANGUAGE' }),
			).rejects.toBeInstanceOf(ConflictException);
			await expect(
				service.createSkill({ name: 'typescript', category: 'LANGUAGE' }),
			).rejects.toThrow('Skill already exists');
			expect(prismaMock.skill.create).not.toHaveBeenCalled();
		});

		it.todo('rejects a duplicate that differs only in casing (issue #59)');
	});

	describe('assignSkillsToDeveloper', () => {
		it('replaces the developer skills with the resolved catalogue entries in one transaction', async () => {
			prismaMock.skill.findMany.mockResolvedValue([
				{ id: 'skill-1', name: 'TypeScript', category: 'LANGUAGE' },
				{ id: 'skill-2', name: 'React', category: 'FRAMEWORK' },
			]);
			transactionMock.developerSkill.deleteMany.mockResolvedValue({
				count: 1,
			});
			transactionMock.developerSkill.createMany.mockResolvedValue({
				count: 2,
			});

			const result = await service.assignSkillsToDeveloper('user-1', [
				'TypeScript',
				'React',
			]);

			expect(prismaMock.skill.findMany).toHaveBeenCalledWith({
				where: {
					name: {
						in: ['typescript', 'react'],
						mode: 'insensitive',
					},
				},
			});
			expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
			expect(transactionMock.developerSkill.deleteMany).toHaveBeenCalledWith({
				where: { developerId: 'user-1' },
			});
			expect(transactionMock.developerSkill.createMany).toHaveBeenCalledWith({
				data: [
					{ developerId: 'user-1', skillId: 'skill-1' },
					{ developerId: 'user-1', skillId: 'skill-2' },
				],
			});
			expect(result).toEqual({ message: 'Skills updated successfully' });
		});

		it('deduplicates repeated skill names, including casing variants', async () => {
			prismaMock.skill.findMany.mockResolvedValue([
				{ id: 'skill-1', name: 'TypeScript', category: 'LANGUAGE' },
				{ id: 'skill-2', name: 'React', category: 'FRAMEWORK' },
			]);
			transactionMock.developerSkill.deleteMany.mockResolvedValue({
				count: 0,
			});
			transactionMock.developerSkill.createMany.mockResolvedValue({
				count: 2,
			});

			const result = await service.assignSkillsToDeveloper('user-1', [
				'TypeScript',
				'typescript',
				'React',
				'REACT',
			]);

			expect(prismaMock.skill.findMany).toHaveBeenCalledWith({
				where: {
					name: {
						in: ['typescript', 'react'],
						mode: 'insensitive',
					},
				},
			});
			expect(transactionMock.developerSkill.createMany).toHaveBeenCalledWith({
				data: [
					{ developerId: 'user-1', skillId: 'skill-1' },
					{ developerId: 'user-1', skillId: 'skill-2' },
				],
			});
			expect(result).toEqual({ message: 'Skills updated successfully' });
		});

		it('clears all skills when given an empty array', async () => {
			prismaMock.skill.findMany.mockResolvedValue([]);
			transactionMock.developerSkill.deleteMany.mockResolvedValue({
				count: 2,
			});

			const result = await service.assignSkillsToDeveloper('user-1', []);

			expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
			expect(transactionMock.developerSkill.deleteMany).toHaveBeenCalledWith({
				where: { developerId: 'user-1' },
			});
			expect(transactionMock.developerSkill.createMany).not.toHaveBeenCalled();
			expect(result).toEqual({ message: 'Skills updated successfully' });
		});

		it('throws NotFoundException when any skill is missing', async () => {
			prismaMock.skill.findMany.mockResolvedValue([
				{ id: 'skill-1', name: 'TypeScript', category: 'LANGUAGE' },
			]);

			await expect(
				service.assignSkillsToDeveloper('user-1', ['TypeScript', 'React']),
			).rejects.toBeInstanceOf(NotFoundException);
			expect(prismaMock.$transaction).not.toHaveBeenCalled();
			expect(transactionMock.developerSkill.deleteMany).not.toHaveBeenCalled();
			expect(transactionMock.developerSkill.createMany).not.toHaveBeenCalled();
		});

		it('keeps the existing skills when the replacement fails midway', async () => {
			prismaMock.skill.findMany.mockResolvedValue([
				{ id: 'skill-2', name: 'React', category: 'FRAMEWORK' },
			]);
			const storedSkillIds = new Set(['skill-1']);
			const deleteMany = jest.fn(() => {
				storedSkillIds.clear();
				return Promise.resolve({ count: 1 });
			});
			const createMany = jest.fn(() =>
				Promise.reject(new Error('write failed')),
			);
			const failingTransaction: DeveloperSkillTransaction = {
				developerSkill: { deleteMany, createMany },
			};
			prismaMock.$transaction.mockImplementationOnce(async (callback) => {
				const snapshot = new Set(storedSkillIds);
				try {
					return await callback(failingTransaction);
				} catch (error) {
					storedSkillIds.clear();
					for (const skillId of snapshot) {
						storedSkillIds.add(skillId);
					}
					throw error;
				}
			});

			await expect(
				service.assignSkillsToDeveloper('user-1', ['React']),
			).rejects.toThrow('write failed');

			expect(storedSkillIds).toEqual(new Set(['skill-1']));
			expect(deleteMany).toHaveBeenCalled();
			expect(createMany).toHaveBeenCalled();
		});
	});
});
