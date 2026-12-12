import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from 'src/prisma/prisma.service';
import type { CreateProjectDto } from './dto/create-project.dto';
import type { UpdateProjectDto } from './dto/update-project.dto';
import { ProjectService } from './project.service';

interface ProjectRecord {
	id: string;
	developerId: string;
}

interface FindUniqueArgs {
	where: { id: string };
}

interface CreateArgs {
	data: CreateProjectDto & { developerId: string };
}

interface UpdateArgs {
	where: { id: string };
	data: UpdateProjectDto;
}

describe('ProjectService', () => {
	let service: ProjectService;

	const prismaMock = {
		project: {
			create: jest.fn<Promise<ProjectRecord>, [CreateArgs]>(),
			findUnique: jest.fn<Promise<ProjectRecord | null>, [FindUniqueArgs]>(),
			update: jest.fn<Promise<ProjectRecord>, [UpdateArgs]>(),
		},
	};

	beforeEach(async () => {
		jest.resetAllMocks();

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				ProjectService,
				{ provide: PrismaService, useValue: prismaMock },
			],
		}).compile();

		service = module.get<ProjectService>(ProjectService);
	});

	describe('createProject', () => {
		it('creates the project for the authenticated developer', async () => {
			const dto: CreateProjectDto = {
				title: 'Talent Hub',
				description: 'Developer directory',
				repoUrl: 'https://github.com/Open-Codex/talent-api',
			};
			const created: ProjectRecord = {
				id: 'project-1',
				developerId: 'user-1',
			};
			prismaMock.project.create.mockResolvedValue(created);

			const result = await service.createProject('user-1', dto);

			expect(prismaMock.project.create).toHaveBeenCalledWith({
				data: { ...dto, developerId: 'user-1' },
			});
			expect(result).toEqual(created);
		});
	});

	describe('updateProject', () => {
		const dto: UpdateProjectDto = { title: 'Renamed' };

		it('updates a project owned by the developer', async () => {
			const updated: ProjectRecord = {
				id: 'project-1',
				developerId: 'user-1',
			};
			prismaMock.project.findUnique.mockResolvedValue({
				id: 'project-1',
				developerId: 'user-1',
			});
			prismaMock.project.update.mockResolvedValue(updated);

			const result = await service.updateProject('user-1', 'project-1', dto);

			expect(prismaMock.project.update).toHaveBeenCalledWith({
				where: { id: 'project-1' },
				data: dto,
			});
			expect(result).toEqual(updated);
		});

		it("rejects updating someone else's project", async () => {
			prismaMock.project.findUnique.mockResolvedValue({
				id: 'project-1',
				developerId: 'user-2',
			});

			await expect(
				service.updateProject('user-1', 'project-1', dto),
			).rejects.toBeInstanceOf(ForbiddenException);
			await expect(
				service.updateProject('user-1', 'project-1', dto),
			).rejects.toThrow('You cannot edit this project');
			expect(prismaMock.project.update).not.toHaveBeenCalled();
		});

		it('throws NotFoundException when the project does not exist', async () => {
			prismaMock.project.findUnique.mockResolvedValue(null);

			await expect(
				service.updateProject('user-1', 'missing', dto),
			).rejects.toBeInstanceOf(NotFoundException);
			await expect(
				service.updateProject('user-1', 'missing', dto),
			).rejects.toThrow('Project not found');
			expect(prismaMock.project.update).not.toHaveBeenCalled();
		});
	});
});
