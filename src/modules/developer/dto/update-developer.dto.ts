import {
	IsOptional,
	IsString,
	IsBoolean,
	IsInt,
	IsNotEmpty,
	IsUrl,
	Matches,
	Min,
	MaxLength,
	IsEnum,
	ValidateIf,
} from 'class-validator';
import { Seniority, AvatarStyle, DeveloperStatus } from '@prisma/client';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateDeveloperDto {
	@ApiPropertyOptional({
		description: 'Display name',
		example: 'Jane Doe',
	})
	@ValidateIf((dto: UpdateDeveloperDto) => dto.name !== undefined)
	@IsString()
	@IsNotEmpty()
	@Matches(/\S/, { message: '$property must not be blank' })
	name?: string;

	@ApiPropertyOptional({
		description: 'Professional seniority level',
		enum: Seniority,
		example: Seniority.SENIOR,
	})
	@IsOptional()
	@IsEnum(Seniority)
	seniority?: Seniority;

	@ApiPropertyOptional({
		description: 'Professional role or title',
		example: 'Full Stack Developer',
	})
	@IsOptional()
	@IsString()
	role?: string;

	@ApiPropertyOptional({
		description: 'Short biography',
		maxLength: 500,
		example: 'Full stack developer focused on TypeScript.',
	})
	@IsOptional()
	@IsString()
	@MaxLength(500)
	bio?: string;

	@ApiPropertyOptional({
		description: 'Long-form README content',
		example: '# Jane Doe',
	})
	@IsOptional()
	@IsString()
	readme?: string;

	@ApiPropertyOptional({
		description: 'Location',
		example: 'Remote',
	})
	@IsOptional()
	@IsString()
	location?: string;

	@ApiPropertyOptional({
		description: 'Years of professional experience',
		minimum: 0,
		example: 5,
	})
	@IsOptional()
	@IsInt()
	@Min(0)
	experienceYears?: number;

	@ApiPropertyOptional({
		description: 'Avatar generation style',
		enum: AvatarStyle,
		example: AvatarStyle.GEOMETRIC,
	})
	@IsOptional()
	@IsEnum(AvatarStyle)
	avatarStyle?: AvatarStyle;

	@ApiPropertyOptional({
		description: 'Deterministic seed used to generate the avatar',
		maxLength: 64,
		example: 'jane-doe',
	})
	@IsOptional()
	@IsString()
	@MaxLength(64)
	avatarSeed?: string;

	@ApiPropertyOptional({
		description: 'Whether the developer accepts remote work',
		example: true,
	})
	@IsOptional()
	@IsBoolean()
	remoteOk?: boolean;

	@ApiPropertyOptional({
		description: 'Current availability status',
		enum: DeveloperStatus,
		example: DeveloperStatus.AVAILABLE,
	})
	@ValidateIf((dto: UpdateDeveloperDto) => dto.status !== undefined)
	@IsEnum(DeveloperStatus)
	status?: DeveloperStatus;

	@ApiPropertyOptional({
		description: 'GitHub profile URL',
		format: 'uri',
		example: 'https://github.com/jane-doe',
	})
	@IsOptional()
	@IsUrl()
	githubUrl?: string;

	@ApiPropertyOptional({
		description: 'LinkedIn profile URL',
		format: 'uri',
		example: 'https://www.linkedin.com/in/jane-doe',
	})
	@IsOptional()
	@IsUrl()
	linkedinUrl?: string;

	@ApiPropertyOptional({
		description: 'Twitter/X profile URL',
		format: 'uri',
		example: 'https://x.com/jane_doe',
	})
	@IsOptional()
	@IsUrl()
	twitterUrl?: string;

	@ApiPropertyOptional({
		description: 'Portfolio URL',
		format: 'uri',
		example: 'https://jane.dev',
	})
	@IsOptional()
	@IsUrl()
	portfolioUrl?: string;
}
