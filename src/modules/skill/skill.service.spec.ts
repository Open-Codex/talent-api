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
	where: { name: { in: string[] } };
}

interface DeleteManyArgs {
	where: { developerId: string };
}

interface CreateManyArgs {
	data: Array<{ developerId: string; skillId: string }>;
}

describe('SkillService', () => {
	let service: SkillService;

	const prismaMock = {
		skill: {
			findUnique: jest.fn<Promise<SkillRecord | null>, [FindUniqueArgs]>(),
			create: jest.fn<Promise<SkillRecord>, [CreateArgs]>(),
			findMany: jest.fn<Promise<SkillRecord[]>, [FindManyArgs]>(),
		},
		developerSkill: {
			deleteMany: jest.fn<Promise<{ count: number }>, [DeleteManyArgs]>(),
			createMany: jest.fn<Promise<{ count: number }>, [CreateManyArgs]>(),
		},
	};

	beforeEach(async () => {
		jest.resetAllMocks();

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
		it('replaces the developer skills with the resolved catalogue entries', async () => {
			prismaMock.skill.findMany.mockResolvedValue([
				{ id: 'skill-1', name: 'typescript', category: 'LANGUAGE' },
				{ id: 'skill-2', name: 'react', category: 'FRAMEWORK' },
			]);
			prismaMock.developerSkill.deleteMany.mockResolvedValue({ count: 1 });
			prismaMock.developerSkill.createMany.mockResolvedValue({ count: 2 });

			const result = await service.assignSkillsToDeveloper('user-1', [
				'TypeScript',
				'React',
			]);

			expect(prismaMock.skill.findMany).toHaveBeenCalledWith({
				where: { name: { in: ['typescript', 'react'] } },
			});
			expect(prismaMock.developerSkill.deleteMany).toHaveBeenCalledWith({
				where: { developerId: 'user-1' },
			});
			expect(prismaMock.developerSkill.createMany).toHaveBeenCalledWith({
				data: [
					{ developerId: 'user-1', skillId: 'skill-1' },
					{ developerId: 'user-1', skillId: 'skill-2' },
				],
			});
			expect(result).toEqual({ message: 'Skills updated successfully' });
		});

		it('throws NotFoundException when any skill is missing', async () => {
			prismaMock.skill.findMany.mockResolvedValue([
				{ id: 'skill-1', name: 'typescript', category: 'LANGUAGE' },
			]);

			await expect(
				service.assignSkillsToDeveloper('user-1', ['TypeScript', 'React']),
			).rejects.toBeInstanceOf(NotFoundException);
			expect(prismaMock.developerSkill.deleteMany).not.toHaveBeenCalled();
			expect(prismaMock.developerSkill.createMany).not.toHaveBeenCalled();
		});

		it.todo(
			'keeps the existing skills when the replacement fails midway (B-API-08)',
		);
	});
});
