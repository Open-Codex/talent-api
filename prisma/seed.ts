import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';

const SEED_ADMIN_EMAIL = 'SEED_ADMIN_EMAIL';
const SEED_ADMIN_PASSWORD = 'SEED_ADMIN_PASSWORD';

const TEST_DEVELOPER_EMAIL = 'developer@opencodex.test';
const TEST_DEVELOPER_USERNAME = 'seed-developer';

const BCRYPT_ROUNDS = 10;

interface SeedProject {
	title: string;
	description: string;
	repoUrl?: string;
	productionUrl?: string;
}

const BASE_SKILLS = [
	{ name: 'JavaScript', category: 'LANGUAGE' },
	{ name: 'TypeScript', category: 'LANGUAGE' },
	{ name: 'Python', category: 'LANGUAGE' },
	{ name: 'Go', category: 'LANGUAGE' },
	{ name: 'Java', category: 'LANGUAGE' },
	{ name: 'Rust', category: 'LANGUAGE' },
	{ name: 'C#', category: 'LANGUAGE' },
	{ name: 'PHP', category: 'LANGUAGE' },
	{ name: 'Ruby', category: 'LANGUAGE' },
	{ name: 'Kotlin', category: 'LANGUAGE' },
	{ name: 'Swift', category: 'LANGUAGE' },
	{ name: 'React', category: 'FRAMEWORK' },
	{ name: 'Next.js', category: 'FRAMEWORK' },
	{ name: 'Vue.js', category: 'FRAMEWORK' },
	{ name: 'Angular', category: 'FRAMEWORK' },
	{ name: 'NestJS', category: 'FRAMEWORK' },
	{ name: 'Express', category: 'FRAMEWORK' },
	{ name: 'Django', category: 'FRAMEWORK' },
	{ name: 'Spring Boot', category: 'FRAMEWORK' },
	{ name: 'Laravel', category: 'FRAMEWORK' },
	{ name: 'Docker', category: 'TOOL' },
	{ name: 'Kubernetes', category: 'TOOL' },
	{ name: 'Git', category: 'TOOL' },
	{ name: 'GitHub Actions', category: 'TOOL' },
	{ name: 'Terraform', category: 'TOOL' },
	{ name: 'Vite', category: 'TOOL' },
	{ name: 'Jest', category: 'TOOL' },
	{ name: 'Playwright', category: 'TOOL' },
	{ name: 'PostgreSQL', category: 'DATABASE' },
	{ name: 'MySQL', category: 'DATABASE' },
	{ name: 'MongoDB', category: 'DATABASE' },
	{ name: 'Redis', category: 'DATABASE' },
	{ name: 'AWS', category: 'CLOUD' },
	{ name: 'Google Cloud', category: 'CLOUD' },
	{ name: 'Azure', category: 'CLOUD' },
	{ name: 'Vercel', category: 'CLOUD' },
] as const;

const TEST_DEVELOPER_SKILLS: string[] = [
	'TypeScript',
	'React',
	'Next.js',
	'NestJS',
	'PostgreSQL',
	'Docker',
];

const TEST_DEVELOPER_PROJECTS: SeedProject[] = [
	{
		title: 'OpenCodex Talent Hub',
		description: 'Developer directory with profiles, skills and projects.',
		repoUrl: 'https://github.com/Open-Codex/talent-api',
	},
	{
		title: 'Internal Dashboard',
		description: 'Internal tooling for reviewing featured developer profiles.',
	},
];

function requireEnv(name: string): string {
	const value = process.env[name];

	if (!value) {
		throw new Error(`Missing required environment variable: ${name}`);
	}

	return value;
}

async function assertAccountIsSeedOwned(
	prisma: PrismaClient,
	email: string,
	username: string,
): Promise<void> {
	const existing = await prisma.developer.findUnique({
		where: { email },
		select: { username: true },
	});

	if (existing && existing.username !== username) {
		throw new Error(
			`Refusing to overwrite ${email}: it belongs to an account with a different username.`,
		);
	}
}

async function seedAdmin(prisma: PrismaClient): Promise<void> {
	const email = requireEnv(SEED_ADMIN_EMAIL);
	const passwordHash = await bcrypt.hash(
		requireEnv(SEED_ADMIN_PASSWORD),
		BCRYPT_ROUNDS,
	);

	await assertAccountIsSeedOwned(prisma, email, 'seed-admin');

	await prisma.developer.upsert({
		where: { email },
		update: {
			passwordHash,
			systemRole: 'ADMIN',
		},
		create: {
			email,
			passwordHash,
			name: 'Seed Admin',
			username: 'seed-admin',
			seniority: 'LEAD',
			role: 'Platform Administrator',
			systemRole: 'ADMIN',
			experienceYears: 10,
			bio: 'Seeded administrator account.',
			avatarStyle: 'GEOMETRIC',
			avatarSeed: 'seed-admin',
			status: 'AVAILABLE',
		},
	});
}

async function seedDeveloper(prisma: PrismaClient) {
	const passwordHash = await bcrypt.hash(
		requireEnv(SEED_ADMIN_PASSWORD),
		BCRYPT_ROUNDS,
	);

	await assertAccountIsSeedOwned(
		prisma,
		TEST_DEVELOPER_EMAIL,
		TEST_DEVELOPER_USERNAME,
	);

	return prisma.developer.upsert({
		where: { email: TEST_DEVELOPER_EMAIL },
		update: { passwordHash },
		create: {
			email: TEST_DEVELOPER_EMAIL,
			passwordHash,
			name: 'Seed Developer',
			username: TEST_DEVELOPER_USERNAME,
			seniority: 'MID',
			role: 'Full Stack Developer',
			experienceYears: 5,
			bio: 'Seeded developer profile with skills and projects.',
			location: 'Remote',
			avatarStyle: 'ABSTRACT',
			avatarSeed: TEST_DEVELOPER_USERNAME,
			status: 'AVAILABLE',
			remoteOk: true,
		},
	});
}

async function seedSkills(prisma: PrismaClient): Promise<void> {
	for (const skill of BASE_SKILLS) {
		await prisma.skill.upsert({
			where: { name: skill.name },
			update: { category: skill.category },
			create: { name: skill.name, category: skill.category },
		});
	}
}

async function assignSkills(
	prisma: PrismaClient,
	developerId: string,
): Promise<void> {
	const skills = await prisma.skill.findMany({
		where: { name: { in: TEST_DEVELOPER_SKILLS } },
		select: { id: true },
	});

	if (skills.length !== TEST_DEVELOPER_SKILLS.length) {
		throw new Error(
			'Base skill catalogue is missing one or more seeded skills.',
		);
	}

	for (const skill of skills) {
		await prisma.developerSkill.upsert({
			where: {
				developerId_skillId: {
					developerId,
					skillId: skill.id,
				},
			},
			update: {},
			create: { developerId, skillId: skill.id },
		});
	}
}

async function seedProjects(
	prisma: PrismaClient,
	developerId: string,
): Promise<void> {
	for (const project of TEST_DEVELOPER_PROJECTS) {
		const existing = await prisma.project.findFirst({
			where: { developerId, title: project.title },
			select: { id: true },
		});

		if (existing) {
			await prisma.project.update({
				where: { id: existing.id },
				data: {
					description: project.description,
					repoUrl: project.repoUrl ?? null,
					productionUrl: project.productionUrl ?? null,
				},
			});
			continue;
		}

		await prisma.project.create({
			data: {
				title: project.title,
				description: project.description,
				repoUrl: project.repoUrl ?? null,
				productionUrl: project.productionUrl ?? null,
				developerId,
			},
		});
	}
}

async function main(): Promise<void> {
	if (process.env.NODE_ENV === 'production') {
		throw new Error('Refusing to seed: NODE_ENV is "production".');
	}

	const prisma = new PrismaClient({
		adapter: new PrismaPg({
			connectionString: requireEnv('DATABASE_URL'),
		}),
	});

	try {
		await seedAdmin(prisma);
		const developer = await seedDeveloper(prisma);
		await seedSkills(prisma);
		await assignSkills(prisma, developer.id);
		await seedProjects(prisma, developer.id);

		const [developers, skills, developerSkills, projects] = await Promise.all([
			prisma.developer.count(),
			prisma.skill.count(),
			prisma.developerSkill.count(),
			prisma.project.count(),
		]);

		console.log(
			`Seed complete: ${developers} developers, ${skills} skills, ${developerSkills} developer-skill links, ${projects} projects.`,
		);
	} finally {
		await prisma.$disconnect();
	}
}

void main().catch((error: unknown) => {
	console.error(error);
	process.exitCode = 1;
});
