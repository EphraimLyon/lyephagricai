import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@lyeph/database';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CreateTransactionDto, ListTransactionsQuery, SummaryQuery } from './dto';
import { FinanceService } from './finance.service';

@ApiTags('finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.FARMER)
@Controller('farms/:farmId')
export class FinanceController {
  constructor(private finance: FinanceService) {}

  @Post('transactions')
  create(
    @Req() req: any,
    @Param('farmId', ParseUUIDPipe) farmId: string,
    @Body() dto: CreateTransactionDto,
  ) {
    return this.finance.create(req.user.id, farmId, dto);
  }

  @Get('transactions')
  list(
    @Req() req: any,
    @Param('farmId', ParseUUIDPipe) farmId: string,
    @Query() q: ListTransactionsQuery,
  ) {
    return this.finance.list(req.user.id, farmId, q);
  }

  @Delete('transactions/:id')
  remove(
    @Req() req: any,
    @Param('farmId', ParseUUIDPipe) farmId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.finance.remove(req.user.id, farmId, id);
  }

  @Get('finance/summary')
  summary(
    @Req() req: any,
    @Param('farmId', ParseUUIDPipe) farmId: string,
    @Query() q: SummaryQuery,
  ) {
    return this.finance.summary(req.user.id, farmId, q.cropCycleId);
  }
}