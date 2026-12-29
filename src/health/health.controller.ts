import { Controller, Get, Header } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { HealthService } from './health.service';

interface HealthResponse {
  status: 'ok';
}

@Controller()
@SkipThrottle()
export class HealthController {
  constructor(private readonly service: HealthService) {}

  @Get('health')
  health(): HealthResponse {
    return { status: 'ok' };
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async ready(): Promise<HealthResponse> {
    await this.service.ready();

    return { status: 'ok' };
  }
}
