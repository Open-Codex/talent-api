import { IsString, IsBoolean, IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateCvDto {
	@ApiPropertyOptional({
		description: 'CV title',
		example: 'Backend Engineer CV',
	})
	@IsString()
	@IsOptional()
	title?: string;

	@ApiPropertyOptional({
		description: 'CV content',
		example: 'Experienced backend engineer...',
	})
	@IsString()
	@IsOptional()
	content?: string;

	@ApiPropertyOptional({
		description: 'Mark this CV as the default one',
		example: true,
	})
	@IsBoolean()
	@IsOptional()
	isDefault?: boolean;
}
