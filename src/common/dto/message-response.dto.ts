import { ApiProperty } from '@nestjs/swagger';

export class MessageResponseDto {
	@ApiProperty({
		description: 'Human-readable result message',
		example: 'Skills updated successfully',
	})
	message!: string;
}
