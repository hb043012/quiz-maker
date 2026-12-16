import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DbModule } from '../db/db.module.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { ConfigService } from '@nestjs/config';
import { LoginLimiter } from './login-limiter.js';

@Module({
  imports: [DbModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    {
      provide: LoginLimiter,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => new LoginLimiter(config),
    },
    AuthGuard,
    { provide: APP_GUARD, useExisting: AuthGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
