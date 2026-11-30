import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@lyeph/database';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CreateCropCycleDto, CreateCropRecordDto, UpdateCropCycleDto } from './dto';
import { CropsService } from './crops.service';

@ApiTags('crops')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.FARMER)
@Controller()
export class CropsController {
  constructor(private crops: CropsService) {}

    @Get('farms/:farmId/crop-cycles')
  listByFarm(@Req() req: any, @Param('farmId') farmId: string) {
    return this.crops.listByFarm(req.user.id, farmId);
  }

  @Get('plots/:plotId/crop-cycles')
  list(@Req() req: any, @Param('plotId') plotId: string) {
    return this.crops.list(req.user.id, plotId);
  }

  @Post('plots/:plotId/crop-cycles')
  create(@Req() req: any, @Param('plotId') plotId: string, @Body() dto: CreateCropCycleDto) {
    return this.crops.create(req.user.id, plotId, dto);
  }

  @Get('crop-cycles/:id')
  findOne(@Req() req: any, @Param('id') id: string) {
    return this.crops.findOne(req.user.id, id);
  }

  @Patch('crop-cycles/:id')
  update(@Req() req: any, @Param('id') id: string, @Body() dto: UpdateCropCycleDto) {
    return this.crops.update(req.user.id, id, dto);
  }

  @Delete('crop-cycles/:id')
  remove(@Req() req: any, @Param('id') id: string) {
    return this.crops.remove(req.user.id, id);
  }

  @Post('crop-cycles/:id/records')
  addRecord(@Req() req: any, @Param('id') id: string, @Body() dto: CreateCropRecordDto) {
    return this.crops.addRecord(req.user.id, id, dto);
  }

  @Delete('crop-cycles/:id/records/:recordId')
  removeRecord(@Req() req: any, @Param('id') id: string, @Param('recordId') recordId: string) {
    return this.crops.removeRecord(req.user.id, id, recordId);
  }
}