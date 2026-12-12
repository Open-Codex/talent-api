import { Controller, Post, Get, Body, UseGuards } from '@nestjs/common';
import { SkillService } from './skill.service';
import { CreateSkillDto } from './dto/create-skill.dto';
import { AssignSkillsDto } from './dto/assign-skills.dto';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import type { AuthenticatedUser } from 'src/common/interfaces/authenticated-user.interface';
import { UserRole } from '@prisma/client';
import {
	ApiTags,
	ApiOperation,
	ApiBearerAuth,
	ApiOkResponse,
	ApiCreatedResponse,
	ApiBadRequestResponse,
	ApiUnauthorizedResponse,
	ApiForbiddenResponse,
	ApiNotFoundResponse,
	ApiConflictResponse,
} from '@nestjs/swagger';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { ErrorResponseDto } from 'src/common/dto/error-response.dto';
import { MessageResponseDto } from 'src/common/dto/message-response.dto';
import { SkillResponseDto } from './dto/skill-response.dto';

@ApiTags('Skill')
@Controller('skill')
export class SkillController {
	constructor(private readonly skillService: SkillService) {}

	@Post()
	@UseGuards(JwtAuthGuard, RolesGuard)
	@Roles(UserRole.ADMIN)
	@ApiBearerAuth()
	@ApiOperation({
		summary: 'Create a skill',
		operationId: 'createSkill',
	})
	@ApiCreatedResponse({
		description: 'Skill created',
		type: SkillResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid payload',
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
	@ApiConflictResponse({
		description: 'Skill already exists',
		type: ErrorResponseDto,
	})
	create(@Body() dto: CreateSkillDto) {
		return this.skillService.createSkill(dto);
	}

	@Get()
	@ApiOperation({
		summary: 'List all skills',
		operationId: 'listSkills',
	})
	@ApiOkResponse({
		description: 'All skills ordered by name',
		type: [SkillResponseDto],
	})
	findAll() {
		return this.skillService.findAll();
	}

	@Post('me')
	@UseGuards(JwtAuthGuard)
	@ApiBearerAuth()
	@ApiOperation({
		summary: 'Assign skills to the current developer',
		operationId: 'assignMySkills',
	})
	@ApiCreatedResponse({
		description: 'Skills updated successfully',
		type: MessageResponseDto,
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
		description: 'One or more skills do not exist',
		type: ErrorResponseDto,
	})
	assignSkills(
		@CurrentUser() user: AuthenticatedUser,
		@Body() dto: AssignSkillsDto,
	) {
		return this.skillService.assignSkillsToDeveloper(user.userId, dto.skills);
	}
}
