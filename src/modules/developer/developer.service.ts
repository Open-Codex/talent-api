import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { QueryDeveloperDto } from './dto/query-developers.dto';
import { Prisma } from '@prisma/client';
import { UpdateDeveloperDto } from './dto/update-developer.dto';

@Injectable()
export class DeveloperService {
	constructor(private prisma: PrismaService) {}

	async findAll(query: QueryDeveloperDto) {
		const {
			page = 1,
			limit = 10,
			stack,
			location,
			seniority,
			status,
			role,
			remoteOk,
			search,
		} = query;
		const skip = (page - 1) * limit;
		const where: Prisma.DeveloperWhereInput = {};

		// Filters
		if (search?.trim()) {
			const term = search.trim();

			where.OR = [
				{ name: { contains: term, mode: 'insensitive' } },
				{ username: { contains: term, mode: 'insensitive' } },
				{ role: { contains: term, mode: 'insensitive' } },
			];
		}

		if (location) {
			where.location = {
				contains: location,
				mode: 'insensitive',
			};
		}

		if (seniority) {
			where.seniority = seniority;
		}

		if (status) {
			where.status = status;
		}

		// Stack Filter
		if (stack) {
			const skillsArray = stack.split(',').map((s) => s.trim());

			where.skills = {
				some: {
					skill: {
						name: {
							in: skillsArray,
							mode: 'insensitive',
						},
					},
				},
			};
		}

		if (role) {
			where.role = {
				contains: role,
				mode: 'insensitive',
			};
		}

		if (remoteOk !== undefined) {
			where.remoteOk = remoteOk;
		}

		const [data, total] = await Promise.all([
			this.prisma.developer.findMany({
				where,
				skip,
				take: limit,
				orderBy: {
					createdAt: 'desc',
				},
				select: {
					id: true,
					name: true,
					username: true,
					seniority: true,
					role: true,
					bio: true,
					location: true,
					experienceYears: true,
					avatarStyle: true,
					avatarSeed: true,
					status: true,
					remoteOk: true,
					featured: true,

					skills: {
						select: {
							skill: {
								select: {
									name: true,
									category: true,
								},
							},
						},
					},
				},
			}),
			this.prisma.developer.count({ where }),
		]);

		return {
			data,
			meta: {
				total,
				page,
				lastPage: Math.ceil(total / limit),
			},
		};
	}

	async findByUsername(username: string) {
		return this.findProfile({ username });
	}

	async findMe(userId: string) {
		return this.findProfile({ id: userId });
	}

	private async findProfile(where: Prisma.DeveloperWhereUniqueInput) {
		const developer = await this.prisma.developer.findUnique({
			where,
			include: {
				skills: {
					include: {
						skill: true,
					},
				},
				projects: true,
			},
		});

		if (!developer) {
			throw new NotFoundException('Developer not found');
		}

		return {
			...developer,
			githubLinked: Boolean(developer.githubId),
		};
	}

	async findFeatured(limit = 6) {
		const data = await this.prisma.developer.findMany({
			where: {
				featured: true,
			},
			take: limit,
			orderBy: {
				createdAt: 'desc',
			},
			select: {
				id: true,
				name: true,
				username: true,
				seniority: true,
				role: true,
				bio: true,
				location: true,
				experienceYears: true,
				avatarStyle: true,
				avatarSeed: true,
				status: true,
				remoteOk: true,
				featured: true,

				skills: {
					select: {
						skill: {
							select: {
								name: true,
								category: true,
							},
						},
					},
				},
			},
		});

		return data;
	}

	async updateProfile(userId: string, dto: UpdateDeveloperDto) {
		const updated = await this.prisma.developer.update({
			where: { id: userId },
			data: dto,
		});

		return {
			...updated,
			githubLinked: Boolean(updated.githubId),
		};
	}

	async setFeatured(id: string, featured: boolean) {
		const developer = await this.prisma.developer.findUnique({
			where: { id },
			select: { id: true },
		});

		if (!developer) {
			throw new NotFoundException('Developer not found');
		}

		return this.prisma.developer.update({
			where: { id },
			data: { featured },
			select: {
				id: true,
				username: true,
				name: true,
				featured: true,
			},
		});
	}
}
