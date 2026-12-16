import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { bearerToken, CurrentUser, Public } from './auth.guard.js';
import { AuthService, type AuthUser } from './auth.service.js';

const credentialsSchema = z.object({
  nickname: z
    .string()
    .trim()
    .regex(
      /^[가-힣a-zA-Z0-9_]{2,20}$/,
      '닉네임은 한글·영문·숫자·_ 2~20자입니다.',
    ),
  password: z.string().min(8, '비밀번호는 8자 이상입니다.').max(72),
});
type Credentials = z.infer<typeof credentialsSchema>;

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('signup')
  signup(@Body({ schema: credentialsSchema }) body: Credentials) {
    return this.auth.signup(body.nickname, body.password);
  }

  /** 로그인은 새로 만드는 자원이 아니므로 200 */
  @Public()
  @Post('login')
  @HttpCode(200)
  login(
    @Body({ schema: credentialsSchema }) body: Credentials,
    @Req() req: Request,
  ) {
    return this.auth.login(body.nickname, body.password, req.ip ?? 'unknown');
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request) {
    await this.auth.logout(bearerToken(req)!);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
