import { ApiProperty } from '@nestjs/swagger';

export class ErrorResponseDto {
	@ApiProperty({
		description: 'HTTP status code',
		example: 400,
	})
	statusCode!: number;

	@ApiProperty({
		description: 'Error message or list of validation messages',
		oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
		example: ['email must be an email'],
	})
	message!: string | string[];

	@ApiProperty({
		description: 'HTTP error name',
		example: 'Bad Request',
	})
	error!: string;
}
