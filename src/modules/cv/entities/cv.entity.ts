import { Exclude, Expose } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

Expose();
export class CvEntity {
	@ApiProperty({
		description: 'CV ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@Expose()
	id!: string;

	@ApiProperty({
		description: 'CV title',
		example: 'Backend Engineer CV',
	})
	@Expose()
	title!: string;

	@ApiProperty({
		description: 'CV content',
		example: 'Experienced backend engineer...',
	})
	@Expose()
	content!: string;

	@ApiProperty({
		description: 'Whether this is the default CV',
		example: false,
	})
	@Expose()
	isDefault!: boolean;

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
		description: 'Owner developer ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@Expose()
	developerId!: string;
}
