import { IsString, IsBoolean, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateCvDto {
	@ApiProperty({
		description: 'CV title',
		example: 'Backend Engineer CV',
	})
	@IsString()
	title!: string;

	@ApiProperty({
		description: 'CV content',
		example: 'Experienced backend engineer...',
	})
	@IsString()
	content!: string;

	@ApiPropertyOptional({
		description: 'Mark this CV as the default one',
		example: false,
	})
	@IsBoolean()
	@IsOptional()
	isDefault?: boolean;
}
