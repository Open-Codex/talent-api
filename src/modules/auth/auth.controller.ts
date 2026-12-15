import { Controller, Body, Post, HttpCode, HttpStatus } from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import {
	ApiTags,
	ApiOperation,
	ApiCreatedResponse,
	ApiOkResponse,
	ApiBadRequestResponse,
	ApiConflictResponse,
	ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ErrorResponseDto } from 'src/common/dto/error-response.dto';
import { TokenResponseDto } from './dto/token-response.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
	constructor(private authService: AuthService) {}

	@Post('register')
	@ApiOperation({
		summary: 'Register a new developer',
		operationId: 'registerDeveloper',
	})
	@ApiCreatedResponse({
		description: 'Developer registered successfully',
		type: TokenResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid payload',
		type: ErrorResponseDto,
	})
	@ApiConflictResponse({
		description: 'Email or username already in use',
		type: ErrorResponseDto,
	})
	async register(@Body() dto: RegisterDto) {
		return this.authService.register(dto);
	}

	@Post('login')
	@HttpCode(HttpStatus.OK)
	@ApiOperation({
		summary: 'Log in a developer',
		operationId: 'loginDeveloper',
	})
	@ApiOkResponse({
		description: 'Developer logged in successfully',
		type: TokenResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid payload',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Invalid credentials',
		type: ErrorResponseDto,
	})
	async login(@Body() dto: LoginDto) {
		return this.authService.login(dto);
	}
}
