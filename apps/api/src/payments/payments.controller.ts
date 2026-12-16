import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  RawBodyRequest,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { RoleCode } from '@lyeph/database';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private payments: PaymentsService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.BUYER, RoleCode.PROCESSOR)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('requests/:requestId/start')
  @HttpCode(200)
  start(@Req() req: any, @Param('requestId', ParseUUIDPipe) requestId: string) {
    return this.payments.start(req.user.id, requestId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.BUYER, RoleCode.PROCESSOR)
  @Get('verify/:reference')
  verify(@Req() req: any, @Param('reference') reference: string) {
    return this.payments.verifyForBuyer(req.user.id, reference);
  }

  // Called by Paystack, not by a logged-in user, so it is protected by the signature instead.
  @SkipThrottle()
  @Post('webhook')
  @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('x-paystack-signature') signature?: string) {
    return this.payments.handleWebhook(req.rawBody, signature);
  }
}