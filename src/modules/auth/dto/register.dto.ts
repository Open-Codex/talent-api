import {
	IsEmail,
	IsString,
	MinLength,
	IsEnum,
	IsNotEmpty,
	Matches,
} from 'class-validator';
import { Seniority } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';

export class RegisterDto {
	@ApiProperty({
		description: 'Unique email address',
		example: 'jane.doe@example.com',
		format: 'email',
	})
	@IsEmail()
	email!: string;

	@ApiProperty({
		description: 'Account password',
		example: 'secret123',
		minLength: 6,
	})
	@IsString()
	@MinLength(6)
	password!: string;

	@ApiProperty({
		description: 'Display name',
		example: 'Jane Doe',
		minLength: 1,
	})
	@IsString()
	@IsNotEmpty()
	@Matches(/\S/, { message: '$property must not be blank' })
	name!: string;

	@ApiProperty({
		description: 'Unique public username',
		example: 'jane-doe',
		minLength: 1,
	})
	@IsString()
	@IsNotEmpty()
	@Matches(/\S/, { message: '$property must not be blank' })
	username!: string;

	@ApiProperty({
		description: 'Professional seniority level',
		enum: Seniority,
		example: Seniority.JUNIOR,
	})
	@IsEnum(Seniority)
	seniority!: Seniority;

	@ApiProperty({
		description: 'Professional role or title',
		example: 'Full Stack Developer',
	})
	@IsString()
	role!: string;
}
