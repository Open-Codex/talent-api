import { IsArray, ArrayNotEmpty, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AssignSkillsDto {
	@ApiProperty({
		description: 'Skill names to assign; replaces the current set',
		example: ['typescript', 'nestjs'],
		type: [String],
		minItems: 1,
	})
	@IsArray()
	@ArrayNotEmpty()
	@IsString({ each: true })
	skills!: string[];
}
