
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { ChatDto } from './dto/chat.dto';
import { CropYieldDto } from './dto/crop-yield.dto';
import { AiService } from './ai.service';

@ApiTags('AI Assistant')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiController {
  constructor(
    private readonly aiService: AiService,
  ) {}

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ask the LyephAgric AI agricultural assistant',
  })
  async chat(
    @Req() req: { user: { id: string } },
    @Body() dto: ChatDto,
  ) {
    return this.aiService.chat(
      req.user.id,
      dto.message,
    );
  }

  @Post('crop-yield/predict')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Predict crop yield using the agricultural ML model',
  })
  async predictCropYield(
    @Body() dto: CropYieldDto,
  ) {
    return this.aiService.predictCropYield(dto);
  }
}
