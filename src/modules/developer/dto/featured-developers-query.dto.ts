import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class FeaturedDevelopersQueryDto {
	@ApiPropertyOptional({
		description: 'Maximum number of featured developers',
		minimum: 1,
		maximum: 50,
		default: 6,
		example: 6,
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(50)
	limit?: number = 6;
}
