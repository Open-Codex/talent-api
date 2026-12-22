import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class GithubExchangeDto {
	@ApiProperty({
		description: 'Short-lived GitHub OAuth exchange code',
		example: 'eyJwcm9wb3NlIjoiZXhjaGFuZ2UiLCJzdWIiOiIuLi4ifQ.signature',
	})
	@IsString()
	@IsNotEmpty()
	@MaxLength(2048)
	code!: string;
}
