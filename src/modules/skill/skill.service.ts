import {
	Injectable,
	ConflictException,
	NotFoundException,
} from '@nestjs/common';
import type { Skill } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { CreateSkillDto } from './dto/create-skill.dto';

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
