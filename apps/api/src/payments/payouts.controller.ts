import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RoleCode } from '@lyeph/database';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { ResolveAccountDto, SaveAccountDto } from './payouts.dto';
import { PayoutsService } from './payouts.service';

@ApiTags('payouts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('payouts')
export class PayoutsController {
  constructor(private payouts: PayoutsService) {}

  // ---- farmers ----

  @Roles(RoleCode.FARMER)
  @Get('banks')
  banks() {
    return this.payouts.banks();
  }

  @Roles(RoleCode.FARMER)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('account/resolve')
  @HttpCode(200)
  resolve(@Body() dto: ResolveAccountDto) {
    return this.payouts.resolveName(dto.bankCode, dto.accountNumber);
  }

  @Roles(RoleCode.FARMER)
  @Get('account')
  account(@Req() req: any) {
    return this.payouts.getAccount(req.user.id);
  }

  @Roles(RoleCode.FARMER)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Put('account')
  saveAccount(@Req() req: any, @Body() dto: SaveAccountDto) {
    return this.payouts.saveAccount(req.user.id, dto);
  }

  @Roles(RoleCode.FARMER)
  @Get('mine')
  mine(@Req() req: any) {
    return this.payouts.mine(req.user.id);
  }

  @Roles(RoleCode.FARMER)
  @Post(':id/retry')
  @HttpCode(200)
  retry(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.retry(req.user.id, id);
  }

  @Roles(RoleCode.FARMER)
  @Post(':id/refresh')
  @HttpCode(200)
  refresh(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.refresh(req.user.id, id);
  }

  // ---- buyers ----

  @Roles(RoleCode.BUYER, RoleCode.PROCESSOR)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('confirm-delivery/:requestId')
  @HttpCode(200)
  confirmDelivery(@Req() req: any, @Param('requestId', ParseUUIDPipe) requestId: string) {
    return this.payouts.confirmDelivery(req.user.id, requestId);
  }
}