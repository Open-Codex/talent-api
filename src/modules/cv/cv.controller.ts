import {
	Controller,
	Get,
	Post,
	Patch,
	Delete,
	Body,
	Param,
	UseGuards,
} from '@nestjs/common';
import { CvService } from './cv.service';
import { CreateCvDto } from './dto/create-cv.dto';
import { UpdateCvDto } from './dto/update-cv.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Serialize } from '../../common/interceptors/serialize.interceptor';
import { CvEntity } from './entities/cv.entity';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import {
	ApiTags,
	ApiBearerAuth,
	ApiOperation,
	ApiOkResponse,
	ApiCreatedResponse,
	ApiBadRequestResponse,
	ApiUnauthorizedResponse,
	ApiNotFoundResponse,
	ApiParam,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../../common/dto/error-response.dto';

@ApiTags('CV')
@ApiBearerAuth()
@Controller('cv')
@UseGuards(JwtAuthGuard)
@Serialize(CvEntity)
export class CvController {
	constructor(private readonly cvService: CvService) {}

	@Get()
	@ApiOperation({
		summary: 'List the current developer CVs',
		operationId: 'listMyCvs',
	})
	@ApiOkResponse({
		description: 'CVs owned by the authenticated developer',
		type: [CvEntity],
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	findAll(@CurrentUser() user: AuthenticatedUser) {
		return this.cvService.findAll(user.userId);
	}

	@Get(':id')
	@ApiOperation({
		summary: 'Get a CV by ID',
		operationId: 'getMyCvById',
	})
	@ApiParam({
		name: 'id',
		description: 'CV ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@ApiOkResponse({
		description: 'CV record',
		type: CvEntity,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiNotFoundResponse({
		description: 'CV not found',
		type: ErrorResponseDto,
	})
	findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
		return this.cvService.findOne(id, user.userId);
	}

	@Post()
	@ApiOperation({
		summary: 'Create a CV',
		operationId: 'createCv',
	})
	@ApiCreatedResponse({
		description: 'CV created',
		type: CvEntity,
	})
	@ApiBadRequestResponse({
		description: 'Invalid payload',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiNotFoundResponse({
		description: 'Developer profile not found',
		type: ErrorResponseDto,
	})
	create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateCvDto) {
		return this.cvService.create(user.userId, dto);
	}

	@Patch(':id')
	@ApiOperation({
		summary: 'Update a CV',
		operationId: 'updateCv',
	})
	@ApiParam({
		name: 'id',
		description: 'CV ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@ApiOkResponse({
		description: 'Updated CV',
		type: CvEntity,
	})
	@ApiBadRequestResponse({
		description: 'Invalid payload',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiNotFoundResponse({
		description: 'CV not found',
		type: ErrorResponseDto,
	})
	update(
		@Param('id') id: string,
		@CurrentUser() user: AuthenticatedUser,
		@Body() dto: UpdateCvDto,
	) {
		return this.cvService.update(id, user.userId, dto);
	}

	@Delete(':id')
	@ApiOperation({
		summary: 'Delete a CV',
		operationId: 'deleteCv',
	})
	@ApiParam({
		name: 'id',
		description: 'CV ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@ApiOkResponse({
		description: 'CV deleted successfully',
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiNotFoundResponse({
		description: 'CV not found',
		type: ErrorResponseDto,
	})
	delete(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
		return this.cvService.delete(id, user.userId);
	}
}
