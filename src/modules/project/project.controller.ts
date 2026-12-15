import {
	Controller,
	Post,
	Get,
	Patch,
	Delete,
	Body,
	Param,
	ParseUUIDPipe,
	UseGuards,
} from '@nestjs/common';
import { ProjectService } from './project.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import type { AuthenticatedUser } from 'src/common/interfaces/authenticated-user.interface';
import {
	ApiTags,
	ApiBearerAuth,
	ApiOperation,
	ApiOkResponse,
	ApiCreatedResponse,
	ApiBadRequestResponse,
	ApiUnauthorizedResponse,
	ApiForbiddenResponse,
	ApiNotFoundResponse,
	ApiParam,
} from '@nestjs/swagger';
import { ErrorResponseDto } from 'src/common/dto/error-response.dto';
import { MessageResponseDto } from 'src/common/dto/message-response.dto';
import { ProjectResponseDto } from './dto/project-response.dto';

@ApiTags('Project')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('project')
export class ProjectController {
	constructor(private readonly projectService: ProjectService) {}

	@Post()
	@ApiOperation({
		summary: 'Create a project',
		operationId: 'createProject',
	})
	@ApiCreatedResponse({
		description: 'Project created',
		type: ProjectResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid payload',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	create(
		@CurrentUser() user: AuthenticatedUser,
		@Body() dto: CreateProjectDto,
	) {
		return this.projectService.createProject(user.userId, dto);
	}

	@Get('me')
	@ApiOperation({
		summary: 'List the current developer projects',
		operationId: 'listMyProjects',
	})
	@ApiOkResponse({
		description: 'Projects owned by the authenticated developer',
		type: [ProjectResponseDto],
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	findMyProjects(@CurrentUser() user: AuthenticatedUser) {
		return this.projectService.findMyProjects(user.userId);
	}

	@Get(':id')
	@ApiOperation({
		summary: 'Get a project public profile',
		operationId: 'getProjectById',
	})
	@ApiParam({
		name: 'id',
		description: 'Project ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@ApiOkResponse({
		description: 'Project profile',
		type: ProjectResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid project ID',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiNotFoundResponse({
		description: 'Project not found',
		type: ErrorResponseDto,
	})
	findByProjectId(@Param('id', ParseUUIDPipe) id: string) {
		return this.projectService.findByProjectId(id);
	}

	@Patch(':id')
	@ApiOperation({
		summary: 'Update a project',
		operationId: 'updateProject',
	})
	@ApiParam({
		name: 'id',
		description: 'Project ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@ApiOkResponse({
		description: 'Updated project',
		type: ProjectResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid project ID or payload',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiForbiddenResponse({
		description: 'Project belongs to another developer',
		type: ErrorResponseDto,
	})
	@ApiNotFoundResponse({
		description: 'Project not found',
		type: ErrorResponseDto,
	})
	update(
		@CurrentUser() user: AuthenticatedUser,
		@Param('id', ParseUUIDPipe) id: string,
		@Body() dto: UpdateProjectDto,
	) {
		return this.projectService.updateProject(user.userId, id, dto);
	}

	@Delete(':id')
	@ApiOperation({
		summary: 'Delete a project',
		operationId: 'deleteProject',
	})
	@ApiParam({
		name: 'id',
		description: 'Project ID',
		format: 'uuid',
		example: '0190f3c2-8f2a-7c3e-9b1a-2d4e6f8a0b1c',
	})
	@ApiOkResponse({
		description: 'Project deleted',
		type: MessageResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid project ID',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiForbiddenResponse({
		description: 'Project belongs to another developer',
		type: ErrorResponseDto,
	})
	@ApiNotFoundResponse({
		description: 'Project not found',
		type: ErrorResponseDto,
	})
	remove(
		@CurrentUser() user: AuthenticatedUser,
		@Param('id', ParseUUIDPipe) id: string,
	) {
		return this.projectService.removeProject(user.userId, id);
	}
}
