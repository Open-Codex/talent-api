import { Type } from 'class-transformer';
import { IsOptional, IsInt, Min, Max, IsEnum, IsString } from 'class-validator';
import { DeveloperStatus, Seniority } from '@prisma/client';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class QueryDeveloperDto {
	@ApiPropertyOptional({
		description: 'Page number (1-based)',
		minimum: 1,
		default: 1,
		example: 1,
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	page?: number = 1;

	@ApiPropertyOptional({
		description: 'Results per page',
		minimum: 1,
		maximum: 50,
		default: 10,
		example: 10,
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(50)
	limit?: number = 10;

	@ApiPropertyOptional({
		description: 'Comma-separated skill names; matches any of them',
		example: 'React,NestJS',
	})
	@IsOptional()
	@IsString()
	stack?: string;

	@ApiPropertyOptional({
		description: 'Case-insensitive location filter',
		example: 'Remote',
	})
	@IsOptional()
	@IsString()
	location?: string;

	@ApiPropertyOptional({
		description: 'Seniority filter',
		enum: Seniority,
		example: Seniority.MID,
	})
	@IsOptional()
	@IsEnum(Seniority)
	seniority?: Seniority;

	@ApiPropertyOptional({
		description: 'Availability status filter',
		enum: DeveloperStatus,
		example: DeveloperStatus.AVAILABLE,
	})
	@IsOptional()
	@IsEnum(DeveloperStatus)
	status?: DeveloperStatus;

	@ApiPropertyOptional({
		description: 'Case-insensitive role filter',
		example: 'Full Stack',
	})
	@IsOptional()
	@IsString()
	role?: string;
}
