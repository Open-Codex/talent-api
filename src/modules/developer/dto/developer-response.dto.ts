import { ApiProperty, OmitType, PickType } from '@nestjs/swagger';
import { DeveloperEntity } from '../entities/developer.entity';

/**
 * Response of `GET /developer` and `GET /developer/featured`: the service
 * selects public listing fields only (no email, README, URLs or timestamps).
 */
export class DeveloperSummaryDto extends PickType(DeveloperEntity, [
	'id',
	'name',
	'username',
	'seniority',
	'role',
	'bio',
	'location',
	'experienceYears',
	'avatarStyle',
	'avatarSeed',
	'status',
	'remoteOk',
	'featured',
	'skills',
] as const) {}

/**
 * Response of `PATCH /developer/me`: the updated developer record without
 * related skills or projects, which the service does not include.
 */
export class DeveloperOwnDto extends OmitType(DeveloperEntity, [
	'skills',
	'projects',
] as const) {}

/**
 * Response of `GET /developer/me`: the own full profile including related
 * skills, projects and the private email.
 */
export class DeveloperProfileDto extends DeveloperEntity {}

/**
 * Response of `GET /developer/:username`: the public full profile including
 * related skills and projects, without the private email.
 */
export class DeveloperPublicProfileDto extends OmitType(DeveloperEntity, [
	'email',
	'githubLinked',
	'githubUsername',
] as const) {}

export class PaginationMetaDto {
	@ApiProperty({
		description: 'Total matching records',
		example: 12,
	})
	total!: number;

	@ApiProperty({
		description: 'Current page (1-based)',
		example: 1,
	})
	page!: number;

	@ApiProperty({
		description: 'Last page number',
		example: 2,
	})
	lastPage!: number;
}

export class DeveloperListResponseDto {
	@ApiProperty({
		description: 'Page of developers',
		type: () => [DeveloperSummaryDto],
	})
	data!: DeveloperSummaryDto[];

	@ApiProperty({
		description: 'Pagination metadata',
		type: () => PaginationMetaDto,
	})
	meta!: PaginationMetaDto;
}
