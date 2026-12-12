import { IsString, IsOptional, IsUrl } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateProjectDto {
	@ApiProperty({
		description: 'Project title',
		example: 'OpenCodex',
	})
	@IsString()
	title!: string;

	@ApiProperty({
		description: 'Project description',
		example: 'Professional developer hub.',
	})
	@IsString()
	description!: string;

	@ApiPropertyOptional({
		description: 'Repository URL',
		format: 'uri',
		example: 'https://github.com/jane-doe/opencodex',
	})
	@IsOptional()
	@IsUrl()
	repoUrl?: string;

	@ApiPropertyOptional({
		description: 'Live project URL',
		format: 'uri',
		example: 'https://opencodex.app',
	})
	@IsOptional()
	@IsUrl()
	productionUrl?: string;
}
