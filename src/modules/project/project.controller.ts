import {
	Controller,
	Post,
	Get,
	Patch,
	Delete,
	Body,
	Param,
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
	ApiResponse,
} from '@nestjs/swagger';

@ApiTags('Project')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('project')
export class ProjectController {
	constructor(private readonly projectService: ProjectService) {}

	@Post()
	@ApiOperation({ summary: 'Create Project' })
	create(
		@CurrentUser() user: AuthenticatedUser,
		@Body() dto: CreateProjectDto,
	) {
		return this.projectService.createProject(user.userId, dto);
	}

	@Get('me')
	@ApiOperation({ summary: 'Get my projects' })
	findMyProjects(@CurrentUser() user: AuthenticatedUser) {
		return this.projectService.findMyProjects(user.userId);
	}

	@Get(':id')
	@ApiOperation({ summary: 'Get Project public profile' })
	@ApiResponse({ status: 200, description: 'Project profile' })
	@ApiResponse({ status: 404, description: 'Project not found' })
	findByProjectId(@Param('id') id: string) {
		return this.projectService.findByProjectId(id);
	}

	@Patch(':id')
	@ApiOperation({ summary: 'Update Project' })
	update(
		@CurrentUser() user: AuthenticatedUser,
		@Param('id') id: string,
		@Body() dto: UpdateProjectDto,
	) {
		return this.projectService.updateProject(user.userId, id, dto);
	}

	@Delete(':id')
	@ApiOperation({ summary: 'Delete Project' })
	remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
		return this.projectService.removeProject(user.userId, id);
	}
}
