import {
	Injectable,
	BadRequestException,
	ConflictException,
	NotFoundException,
} from '@nestjs/common';
import type { Skill, SkillCategory } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { CreateSkillDto } from './dto/create-skill.dto';
import { UpdateSkillDto } from './dto/update-skill.dto';

@Injectable()
export class SkillService {
	constructor(private prisma: PrismaService) {}

	async createSkill(dto: CreateSkillDto) {
		const existing = await this.prisma.skill.findUnique({
			where: { name: dto.name },
		});

		if (existing) {
			throw new ConflictException('Skill already exists');
		}

		return this.prisma.skill.create({
			data: {
				name: dto.name.toLocaleLowerCase(),
				category: dto.category,
			},
		});
	}

	async findAll() {
		return this.prisma.skill.findMany({
			orderBy: { name: 'asc' },
		});
	}

	async updateSkill(id: string, dto: UpdateSkillDto) {
		if (dto.name === undefined && dto.category === undefined) {
			throw new BadRequestException(
				'At least one of name or category is required',
			);
		}

		const skill = await this.prisma.skill.findUnique({ where: { id } });

		if (!skill) {
			throw new NotFoundException('Skill not found');
		}

		const data: { name?: string; category?: SkillCategory } = {};

		if (dto.name !== undefined) {
			data.name = dto.name.trim().toLocaleLowerCase();
		}

		if (dto.category !== undefined) {
			data.category = dto.category;
		}

		if (data.name !== undefined) {
			const duplicate = await this.prisma.skill.findFirst({
				where: {
					name: { equals: data.name, mode: 'insensitive' },
					NOT: { id },
				},
			});

			if (duplicate) {
				throw new ConflictException('Skill already exists');
			}
		}

		return this.prisma.skill.update({
			where: { id },
			data,
		});
	}

	async deleteSkill(id: string) {
		await this.prisma.$transaction(async (tx) => {
			const skill = await tx.skill.findUnique({ where: { id } });

			if (!skill) {
				throw new NotFoundException('Skill not found');
			}

			await tx.developerSkill.deleteMany({ where: { skillId: id } });
			await tx.skill.delete({ where: { id } });
		});

		return { message: 'Skill deleted' };
	}

	async assignSkillsToDeveloper(userId: string, skills: string[]) {
		const normalizedNames = [
			...new Set(skills.map((name) => name.toLocaleLowerCase())),
		];

		const existingSkills = await this.prisma.skill.findMany({
			where: {
				name: {
					in: normalizedNames,
					mode: 'insensitive',
				},
			},
		});

		const skillsByName = new Map<string, Skill>();

		for (const skill of existingSkills) {
			const key = skill.name.toLocaleLowerCase();

			if (!skillsByName.has(key)) {
				skillsByName.set(key, skill);
			}
		}

		const resolvedSkills: Skill[] = [];

		for (const name of normalizedNames) {
			const skill = skillsByName.get(name);

			if (!skill) {
				throw new NotFoundException('One or more skills not found');
			}

			resolvedSkills.push(skill);
		}

		await this.prisma.$transaction(async (tx) => {
			await tx.developerSkill.deleteMany({
				where: { developerId: userId },
			});

			if (resolvedSkills.length > 0) {
				await tx.developerSkill.createMany({
					data: resolvedSkills.map((skill) => ({
						developerId: userId,
						skillId: skill.id,
					})),
				});
			}
		});

		return { message: 'Skills updated successfully' };
	}
}
