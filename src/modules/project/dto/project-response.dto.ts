import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ProjectResponseDto {
	@ApiProperty({
		description: 'Project ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	id!: string;

	@ApiProperty({
		description: 'Owner developer ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	developerId!: string;

	@ApiProperty({
		description: 'Project title',
		example: 'OpenCodex',
	})
	title!: string;

	@ApiProperty({
		description: 'Project description',
		example: 'Professional developer hub.',
	})
	description!: string;

	@ApiPropertyOptional({
		description: 'Repository URL',
		format: 'uri',
		nullable: true,
		example: 'https://github.com/jane-doe/opencodex',
	})
	repoUrl?: string | null;

	@ApiPropertyOptional({
		description: 'Live project URL',
		format: 'uri',
		nullable: true,
		example: 'https://opencodex.app',
	})
	productionUrl?: string | null;

	@ApiProperty({
		description: 'Creation timestamp',
		format: 'date-time',
		example: '2026-12-12T10:00:00.000Z',
	})
	createdAt!: Date;

	@ApiProperty({
		description: 'Last update timestamp',
		format: 'date-time',
		example: '2026-12-12T10:00:00.000Z',
	})
	updatedAt!: Date;
}
