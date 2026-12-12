import { ApiProperty } from '@nestjs/swagger';

export class TokenResponseDto {
	@ApiProperty({
		description: 'JWT access token valid for 7 days',
		example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
	})
	access_token!: string;
}
