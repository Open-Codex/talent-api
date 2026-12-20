import { ApiProperty } from '@nestjs/swagger';

export class DeveloperFeaturedResponseDto {
	@ApiProperty({
		description: 'Developer ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	id!: string;

	@ApiProperty({
		description: 'Public username',
		example: 'jane-doe',
	})
	username!: string;

	@ApiProperty({
		description: 'Display name',
		example: 'Jane Doe',
	})
	name!: string;

	@ApiProperty({
		description: 'Whether the developer is featured',
		example: true,
	})
	featured!: boolean;
}
