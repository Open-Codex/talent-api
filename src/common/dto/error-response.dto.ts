import { ApiProperty } from '@nestjs/swagger';

export enum ApiErrorCode {
	VALIDATION_ERROR = 'VALIDATION_ERROR',
	UNAUTHORIZED = 'UNAUTHORIZED',
	FORBIDDEN = 'FORBIDDEN',
	NOT_FOUND = 'NOT_FOUND',
	CONFLICT = 'CONFLICT',
	RATE_LIMITED = 'RATE_LIMITED',
	INTERNAL_ERROR = 'INTERNAL_ERROR',
	HTTP_ERROR = 'HTTP_ERROR',
}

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

	@ApiProperty({
		description: 'Stable machine-readable error code',
		enum: ApiErrorCode,
		example: ApiErrorCode.VALIDATION_ERROR,
	})
	code!: ApiErrorCode;
}
