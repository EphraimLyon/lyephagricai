import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@lyeph/database';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CreateFarmDto, CreatePlotDto, UpdateFarmDto, UpdatePlotDto } from './dto';
import { FarmsService } from './farms.service';

@ApiTags('farms')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.FARMER)
@Controller('farms')
export class FarmsController {
  constructor(private farms: FarmsService) {}

  @Post()
  create(@Req() req: any, @Body() dto: CreateFarmDto) {
    return this.farms.create(req.user.id, dto);
  }

  @Get()
  findMine(@Req() req: any) {
    return this.farms.findMine(req.user.id);
  }

  @Get(':id')
  findOne(@Req() req: any, @Param('id') id: string) {
    return this.farms.findOne(req.user.id, id);
  }

  @Patch(':id')
  update(@Req() req: any, @Param('id') id: string, @Body() dto: UpdateFarmDto) {
    return this.farms.update(req.user.id, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: any, @Param('id') id: string) {
    return this.farms.remove(req.user.id, id);
  }

  @Post(':id/plots')
  addPlot(@Req() req: any, @Param('id') id: string, @Body() dto: CreatePlotDto) {
    return this.farms.addPlot(req.user.id, id, dto);
  }

  @Patch(':id/plots/:plotId')
  updatePlot(
    @Req() req: any,
    @Param('id') id: string,
    @Param('plotId') plotId: string,
    @Body() dto: UpdatePlotDto,
  ) {
    return this.farms.updatePlot(req.user.id, id, plotId, dto);
  }

  @Delete(':id/plots/:plotId')
  removePlot(@Req() req: any, @Param('id') id: string, @Param('plotId') plotId: string) {
    return this.farms.removePlot(req.user.id, id, plotId);
  }
}