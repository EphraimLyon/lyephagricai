import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@lyeph/database';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CreateFarmDto } from './dto';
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
}
