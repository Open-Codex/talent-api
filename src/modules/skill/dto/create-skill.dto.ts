import { IsString, IsEnum } from 'class-validator';
import { SkillCategory } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';

export class CreateSkillDto {
	@ApiProperty({
		description: 'Unique skill name; stored lowercased',
		example: 'Typescript',
	})
	@IsString()
	name!: string;

	@ApiProperty({
		description: 'Skill category',
		enum: SkillCategory,
		example: SkillCategory.LANGUAGE,
	})
	@IsEnum(SkillCategory)
	category!: SkillCategory;
}
