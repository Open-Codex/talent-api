import { ApiProperty } from '@nestjs/swagger';
import { SkillCategory } from '@prisma/client';

export class SkillResponseDto {
	@ApiProperty({
		description: 'Skill ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	id!: string;

	@ApiProperty({
		description: 'Skill name, stored lowercased',
		example: 'typescript',
	})
	name!: string;

	@ApiProperty({
		description: 'Skill category',
		enum: SkillCategory,
		example: SkillCategory.LANGUAGE,
	})
	category!: SkillCategory;
}
