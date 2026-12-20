import {
	IsEnum,
	IsNotEmpty,
	IsString,
	Matches,
	ValidateIf,
} from 'class-validator';
import { SkillCategory } from '@prisma/client';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateSkillDto {
	@ApiPropertyOptional({
		description: 'Unique skill name; trimmed and stored lowercased',
		example: 'TypeScript',
	})
	@ValidateIf((dto: UpdateSkillDto) => dto.name !== undefined)
	@IsString()
	@IsNotEmpty()
	@Matches(/\S/, { message: '$property must not be blank' })
	name?: string;

	@ApiPropertyOptional({
		description: 'Skill category',
		enum: SkillCategory,
		example: SkillCategory.LANGUAGE,
	})
	@ValidateIf((dto: UpdateSkillDto) => dto.category !== undefined)
	@IsEnum(SkillCategory)
	category?: SkillCategory;
}
