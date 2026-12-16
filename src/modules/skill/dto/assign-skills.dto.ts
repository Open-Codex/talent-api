import { IsArray, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AssignSkillsDto {
	@ApiProperty({
		description:
			'Skill names to assign; replaces the current set (an empty array clears all skills)',
		example: ['typescript', 'nestjs'],
		type: [String],
	})
	@IsArray()
	@IsString({ each: true })
	skills!: string[];
}
