import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('Health')
@Controller()
export class AppController {
	constructor(private readonly appService: AppService) {}

	@Get()
	@ApiOperation({
		summary: 'API health check',
		operationId: 'getHello',
	})
	@ApiOkResponse({
		description: 'API is reachable',
		schema: {
			type: 'string',
			example: 'Hello World!',
		},
	})
	getHello(): string {
		return this.appService.getHello();
	}
}
