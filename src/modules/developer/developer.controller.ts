import {
	Body,
	Controller,
	Get,
	Param,
	ParseUUIDPipe,
	Patch,
	UseGuards,
} from '@nestjs/common';
import { minutes, Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { DeveloperService } from './developer.service';
import {
	ApiTags,
	ApiOperation,
	ApiBearerAuth,
	ApiOkResponse,
	ApiBadRequestResponse,
	ApiUnauthorizedResponse,
	ApiForbiddenResponse,
	ApiNotFoundResponse,
	ApiParam,
} from '@nestjs/swagger';
import { Serialize } from 'src/common/interceptors/serialize.interceptor';
import {
	DeveloperEntity,
	DeveloperPublicEntity,
} from './entities/developer.entity';
import { Query } from '@nestjs/common';
import { QueryDeveloperDto } from './dto/query-developers.dto';
import { FeaturedDevelopersQueryDto } from './dto/featured-developers-query.dto';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import type { AuthenticatedUser } from 'src/common/interfaces/authenticated-user.interface';
import { UpdateDeveloperDto } from './dto/update-developer.dto';
import { UpdateFeaturedDto } from './dto/update-featured.dto';
import { DeveloperFeaturedResponseDto } from './dto/developer-featured-response.dto';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import {
	DeveloperListResponseDto,
	DeveloperOwnDto,
	DeveloperProfileDto,
	DeveloperPublicProfileDto,
	DeveloperSummaryDto,
} from './dto/developer-response.dto';
import { ErrorResponseDto } from 'src/common/dto/error-response.dto';

@ApiTags('Developer')
@Controller('developer')
export class DeveloperController {
	constructor(private readonly developerService: DeveloperService) {}

	@Get()
	@Throttle({ default: { limit: 120, ttl: minutes(1) } })
	@Serialize(DeveloperPublicEntity)
	@ApiOperation({
		summary: 'List developers',
		operationId: 'listDevelopers',
	})
	@ApiOkResponse({
		description: 'Paginated list of public developer profiles',
		type: DeveloperListResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid query parameters',
		type: ErrorResponseDto,
	})
	findAll(@Query() query: QueryDeveloperDto) {
		return this.developerService.findAll(query);
	}

	@Get('featured')
	@Throttle({ default: { limit: 60, ttl: minutes(1) } })
	@Serialize(DeveloperPublicEntity)
	@ApiOperation({
		summary: 'Get featured developers',
		operationId: 'listFeaturedDevelopers',
	})
	@ApiOkResponse({
		description: 'Featured developers',
		type: [DeveloperSummaryDto],
	})
	@ApiBadRequestResponse({
		description: 'Invalid limit query parameter',
		type: ErrorResponseDto,
	})
	findFeatured(@Query() query: FeaturedDevelopersQueryDto) {
		return this.developerService.findFeatured(query.limit);
	}

	@Get('me')
	@UseGuards(JwtAuthGuard)
	@ApiBearerAuth()
	@ApiOperation({
		summary: 'Get the current developer profile',
		operationId: 'getMyDeveloper',
	})
	@ApiOkResponse({
		description: 'Current developer profile with skills and projects',
		type: DeveloperProfileDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiNotFoundResponse({
		description: 'Developer not found',
		type: ErrorResponseDto,
	})
	@Serialize(DeveloperEntity)
	findMe(@CurrentUser() user: AuthenticatedUser) {
		return this.developerService.findMe(user.userId);
	}

	@Get(':username')
	@Throttle({ default: { limit: 120, ttl: minutes(1) } })
	@Serialize(DeveloperPublicEntity)
	@ApiOperation({
		summary: 'Get a developer public profile',
		operationId: 'getDeveloperByUsername',
	})
	@ApiParam({
		name: 'username',
		description: 'Public username',
		example: 'jane-doe',
	})
	@ApiOkResponse({
		description: 'Developer public profile',
		type: DeveloperPublicProfileDto,
	})
	@ApiNotFoundResponse({
		description: 'Developer not found',
		type: ErrorResponseDto,
	})
	findByUsername(@Param('username') usernname: string) {
		return this.developerService.findByUsername(usernname);
	}

	@Patch('me')
	@UseGuards(JwtAuthGuard)
	@ApiBearerAuth()
	@ApiOperation({
		summary: 'Update the current developer profile',
		operationId: 'updateMyDeveloper',
	})
	@ApiOkResponse({
		description: 'Updated developer profile',
		type: DeveloperOwnDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid payload',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@Serialize(DeveloperEntity)
	updateProfile(
		@CurrentUser() user: AuthenticatedUser,
		@Body() dto: UpdateDeveloperDto,
	) {
		return this.developerService.updateProfile(user.userId, dto);
	}

	@Patch(':id/featured')
	@UseGuards(JwtAuthGuard, RolesGuard)
	@Roles(UserRole.ADMIN)
	@ApiBearerAuth()
	@ApiOperation({
		summary: 'Set the featured flag for a developer',
		operationId: 'setDeveloperFeatured',
	})
	@ApiParam({
		name: 'id',
		description: 'Developer ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@ApiOkResponse({
		description: 'Updated featured state',
		type: DeveloperFeaturedResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid developer ID or payload',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiForbiddenResponse({
		description: 'Admin role required',
		type: ErrorResponseDto,
	})
	@ApiNotFoundResponse({
		description: 'Developer not found',
		type: ErrorResponseDto,
	})
	setFeatured(
		@Param('id', ParseUUIDPipe) id: string,
		@Body() dto: UpdateFeaturedDto,
	) {
		return this.developerService.setFeatured(id, dto.featured);
	}
}
