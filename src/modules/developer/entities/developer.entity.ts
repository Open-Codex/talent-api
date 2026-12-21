import { Exclude, Expose, Type } from 'class-transformer';
import {
	ApiHideProperty,
	ApiProperty,
	ApiPropertyOptional,
} from '@nestjs/swagger';
import {
	AvatarStyle,
	DeveloperStatus,
	Seniority,
	SkillCategory,
} from '@prisma/client';
import { ProjectResponseDto } from 'src/modules/project/dto/project-response.dto';

class SkillItem {
	@ApiProperty({
		description: 'Skill name',
		example: 'typescript',
	})
	@Expose()
	name!: string;

	@ApiProperty({
		description: 'Skill category',
		enum: SkillCategory,
		example: SkillCategory.LANGUAGE,
	})
	@Expose()
	category!: SkillCategory;
}

class DeveloperSkillEntity {
	@ApiProperty({
		description: 'Skill assigned to the developer',
		type: () => SkillItem,
	})
	@Expose()
	@Type(() => SkillItem)
	skill!: SkillItem;
}

export class DeveloperEntity {
	@ApiProperty({
		description: 'Developer ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@Expose()
	id!: string;

	@ApiProperty({
		description: 'Email address',
		format: 'email',
		example: 'jane.doe@example.com',
	})
	@Expose()
	email!: string;

	@Exclude()
	passwordHash!: string;

	@ApiProperty({
		description: 'Display name',
		example: 'Jane Doe',
	})
	@Expose()
	name!: string;

	@ApiProperty({
		description: 'Public username',
		example: 'jane-doe',
	})
	@Expose()
	username!: string;

	@ApiProperty({
		description: 'Professional seniority level',
		enum: Seniority,
		example: Seniority.SENIOR,
	})
	@Expose()
	seniority!: Seniority;

	@ApiProperty({
		description: 'Professional role or title',
		example: 'Full Stack Developer',
	})
	@Expose()
	role!: string;

	@ApiPropertyOptional({
		description: 'Short biography',
		nullable: true,
		example: 'Full stack developer focused on TypeScript.',
	})
	@Expose()
	bio?: string;

	@ApiPropertyOptional({
		description: 'Long-form README content',
		nullable: true,
		example: '# Jane Doe',
	})
	@Expose()
	readme?: string;

	@ApiPropertyOptional({
		description: 'Location',
		nullable: true,
		example: 'Remote',
	})
	@Expose()
	location?: string;

	@ApiProperty({
		description: 'Years of professional experience',
		example: 5,
	})
	@Expose()
	experienceYears!: number;

	@ApiProperty({
		description: 'Avatar generation style',
		enum: AvatarStyle,
		example: AvatarStyle.GEOMETRIC,
	})
	@Expose()
	avatarStyle!: AvatarStyle;

	@ApiProperty({
		description: 'Avatar seed',
		example: 'jane-doe',
	})
	@Expose()
	avatarSeed!: string;

	@ApiProperty({
		description: 'Availability status',
		enum: DeveloperStatus,
		example: DeveloperStatus.AVAILABLE,
	})
	@Expose()
	status!: DeveloperStatus;

	@ApiProperty({
		description: 'Whether the developer accepts remote work',
		example: true,
	})
	@Expose()
	remoteOk!: boolean;

	@ApiPropertyOptional({
		description: 'GitHub profile URL',
		format: 'uri',
		nullable: true,
		example: 'https://github.com/jane-doe',
	})
	@Expose()
	githubUrl?: string;

	@ApiPropertyOptional({
		description: 'LinkedIn profile URL',
		format: 'uri',
		nullable: true,
		example: 'https://www.linkedin.com/in/jane-doe',
	})
	@Expose()
	linkedinUrl?: string;

	@ApiPropertyOptional({
		description: 'Twitter/X profile URL',
		format: 'uri',
		nullable: true,
		example: 'https://x.com/jane_doe',
	})
	@Expose()
	twitterUrl?: string;

	@ApiPropertyOptional({
		description: 'Portfolio URL',
		format: 'uri',
		nullable: true,
		example: 'https://jane.dev',
	})
	@Expose()
	portfolioUrl?: string;

	@ApiProperty({
		description: 'Whether a GitHub account is linked for OAuth login',
		example: false,
	})
	@Expose()
	githubLinked!: boolean;

	@ApiPropertyOptional({
		description: 'Linked GitHub username',
		nullable: true,
		example: 'jane-doe',
	})
	@Expose()
	githubUsername?: string | null;

	@ApiProperty({
		description: 'Whether the developer is featured',
		example: false,
	})
	@Expose()
	featured!: boolean;

	@ApiProperty({
		description: 'Creation timestamp',
		format: 'date-time',
		example: '2026-12-12T10:00:00.000Z',
	})
	@Expose()
	createdAt!: Date;

	@ApiProperty({
		description: 'Last update timestamp',
		format: 'date-time',
		example: '2026-12-12T10:00:00.000Z',
	})
	@Expose()
	updatedAt!: Date;

	@ApiProperty({
		description: 'Skills assigned to the developer',
		type: () => [DeveloperSkillEntity],
	})
	@Expose()
	@Type(() => DeveloperSkillEntity)
	skills!: DeveloperSkillEntity[];

	@ApiProperty({
		description: 'Projects owned by the developer',
		type: () => [ProjectResponseDto],
	})
	@Expose()
	projects!: ProjectResponseDto[];

	constructor(partial: Partial<DeveloperEntity>) {
		Object.assign(this, partial);
	}
}

/**
 * Public profile serializer: same shape as `DeveloperEntity` without the
 * private email field. Used by unauthenticated developer endpoints.
 */
export class DeveloperPublicEntity extends DeveloperEntity {
	@Exclude()
	@ApiHideProperty()
	declare email: string;

	@Exclude()
	@ApiHideProperty()
	declare githubLinked: boolean;

	@Exclude()
	@ApiHideProperty()
	declare githubUsername?: string | null;
}
