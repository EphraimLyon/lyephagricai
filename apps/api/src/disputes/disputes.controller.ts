
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@lyeph/database';

import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';

import {
  CreateDisputeDto,
  ListDisputesQueryDto,
  ResolveDisputeDto,
  SellerDisputeResponseDto,
} from './disputes.dto';

import { DisputesService } from './disputes.service';

@ApiTags('disputes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('disputes')
export class DisputesController {
  constructor(private readonly disputes: DisputesService) {}

  // -------------------------------------------------------
  // BUYER: OPEN DISPUTE
  // -------------------------------------------------------

  @Roles(RoleCode.BUYER, RoleCode.PROCESSOR)
  @Post('requests/:requestId')
  open(
    @Req() req: any,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body() dto: CreateDisputeDto,
  ) {
    return this.disputes.openDispute(
      req.user.id,
      requestId,
      dto,
    );
  }

  // -------------------------------------------------------
  // BUYER: VIEW OWN DISPUTES
  // -------------------------------------------------------

  @Roles(RoleCode.BUYER, RoleCode.PROCESSOR)
  @Get('mine')
  mine(
    @Req() req: any,
    @Query() query: ListDisputesQueryDto,
  ) {
    return this.disputes.buyerDisputes(
      req.user.id,
      query,
    );
  }

  // -------------------------------------------------------
  // SELLER: VIEW DISPUTES AGAINST THEIR SALES
  // -------------------------------------------------------

  @Roles(RoleCode.FARMER)
  @Get('seller')
  sellerDisputes(
    @Req() req: any,
    @Query() query: ListDisputesQueryDto,
  ) {
    return this.disputes.sellerDisputes(
      req.user.id,
      query,
    );
  }

  // -------------------------------------------------------
  // ADMIN: VIEW ALL DISPUTES
  // -------------------------------------------------------

  @Roles(RoleCode.ADMIN)
  @Get('admin')
  adminDisputes(
    @Query() query: ListDisputesQueryDto,
  ) {
    return this.disputes.adminDisputes(query);
  }

  // -------------------------------------------------------
  // SELLER: RESPOND TO A DISPUTE
  // -------------------------------------------------------

  @Roles(RoleCode.FARMER)
  @Patch(':id/seller-response')
  sellerRespond(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SellerDisputeResponseDto,
  ) {
    return this.disputes.sellerRespond(
      id,
      req.user.id,
      dto,
    );
  }

  // -------------------------------------------------------
  // ADMIN: RESOLVE A DISPUTE
  // -------------------------------------------------------

  @Roles(RoleCode.ADMIN)
  @Patch(':id/resolve')
  resolve(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDisputeDto,
  ) {
    return this.disputes.resolve(
      id,
      req.user.id,
      dto,
    );
  }

  // -------------------------------------------------------
  // AUTHORIZED USER: VIEW ONE DISPUTE
  // -------------------------------------------------------

  @Roles(
    RoleCode.BUYER,
    RoleCode.PROCESSOR,
    RoleCode.FARMER,
    RoleCode.ADMIN,
  )
  @Get(':id')
  getOne(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    // The service expects: dispute ID, user ID, then user roles.
    // Normalize roles because authentication strategies may expose
    // either a string or an array.
    const roles: string[] = Array.isArray(req.user.roles)
      ? req.user.roles
      : typeof req.user.roles === 'string'
        ? [req.user.roles]
        : req.user.role
          ? [req.user.role]
          : [];

    return this.disputes.getOne(
      id,
      req.user.id,
      roles,
    );
  }
}
