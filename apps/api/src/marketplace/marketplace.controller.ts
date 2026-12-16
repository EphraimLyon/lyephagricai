import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@lyeph/database';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { MarketplaceService } from './marketplace.service';
import { AcceptRequestDto, CreateListingDto, CreateRequestDto, ListListingsQuery, UpdateListingDto } from './dto';

@ApiTags('marketplace')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('marketplace')
export class MarketplaceController {
  constructor(private market: MarketplaceService) {}

  // ---- anyone logged in ----

  @Get('listings')
  list(@Query() q: ListListingsQuery) {
    return this.market.listListings(q);
  }

  @Get('listings/:id')
  getOne(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.market.getListing(req.user.id, id);
  }

  // ---- farmers (sellers) ----

  @Roles(RoleCode.FARMER)
  @Post('listings')
  create(@Req() req: any, @Body() dto: CreateListingDto) {
    return this.market.createListing(req.user.id, dto);
  }

  @Roles(RoleCode.FARMER)
  @Get('my-listings')
  myListings(@Req() req: any) {
    return this.market.myListings(req.user.id);
  }

  @Roles(RoleCode.FARMER)
  @Patch('listings/:id')
  update(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateListingDto) {
    return this.market.updateListing(req.user.id, id, dto);
  }

  @Roles(RoleCode.FARMER)
  @Get('incoming-requests')
  incoming(@Req() req: any) {
    return this.market.incomingRequests(req.user.id);
  }

  @Roles(RoleCode.FARMER)
  @Patch('requests/:id/accept')
  accept(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AcceptRequestDto) {
    return this.market.accept(req.user.id, id, dto);
  }

  @Roles(RoleCode.FARMER)
  @Patch('requests/:id/decline')
  decline(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.market.decline(req.user.id, id);
  }

  // ---- buyers ----

  @Roles(RoleCode.BUYER, RoleCode.PROCESSOR)
  @Post('listings/:id/requests')
  request(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateRequestDto) {
    return this.market.createRequest(req.user.id, id, dto);
  }

  @Roles(RoleCode.BUYER, RoleCode.PROCESSOR)
  @Get('my-requests')
  myRequests(@Req() req: any) {
    return this.market.myRequests(req.user.id);
  }

  @Roles(RoleCode.BUYER, RoleCode.PROCESSOR)
  @Patch('requests/:id/cancel')
  cancel(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.market.cancel(req.user.id, id);
  }
}