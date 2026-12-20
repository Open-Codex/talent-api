import { IsBoolean } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UpdateFeaturedDto {
	@ApiProperty({
		description: 'Whether the developer should be featured on the home page',
		example: true,
	})
	@IsBoolean()
	featured!: boolean;
}
