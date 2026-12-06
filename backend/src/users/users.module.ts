import { Module } from '@nestjs/common';
import { DbModule } from '../db/db.module.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [DbModule],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
