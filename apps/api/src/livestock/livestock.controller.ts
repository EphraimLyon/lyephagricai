import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@lyeph/database';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CreateBatchDto, CreateLivestockRecordDto, UpdateBatchDto } from './dto';
import { LivestockService } from './livestock.service';

@ApiTags('livestock')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.FARMER)
@Controller()
export class LivestockController {
  constructor(private livestock: LivestockService) {}

  @Post('farms/:farmId/livestock')
  createBatch(
    @Req() req: any,
    @Param('farmId', ParseUUIDPipe) farmId: string,
    @Body() dto: CreateBatchDto,
  ) {
    return this.livestock.createBatch(req.user.id, farmId, dto);
  }

  @Get('farms/:farmId/livestock')
  listBatches(@Req() req: any, @Param('farmId', ParseUUIDPipe) farmId: string) {
    return this.livestock.listBatches(req.user.id, farmId);
  }

  @Get('livestock/:id')
  findOne(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.livestock.findOne(req.user.id, id);
  }

  @Patch('livestock/:id')
  update(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBatchDto) {
    return this.livestock.update(req.user.id, id, dto);
  }

  @Delete('livestock/:id')
  remove(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.livestock.remove(req.user.id, id);
  }

  @Post('livestock/:id/records')
  addRecord(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateLivestockRecordDto,
  ) {
    return this.livestock.addRecord(req.user.id, id, dto);
  }

  @Delete('livestock/:id/records/:recordId')
  removeRecord(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recordId', ParseUUIDPipe) recordId: string,
  ) {
    return this.livestock.removeRecord(req.user.id, id, recordId);
  }
}