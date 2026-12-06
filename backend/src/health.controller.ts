import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/auth.guard.js';

/** 배포 플랫폼이 서버가 살아 있는지 확인하는 주소 */
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check() {
    return { ok: true };
  }
}
