
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  DisputeReason,
  DisputeResolution,
  DisputeStatus,
} from '@lyeph/database';

export class CreateDisputeDto {
  @IsEnum(DisputeReason)
  reason: DisputeReason;

  @IsString()
  @MinLength(20)
  @MaxLength(5000)
  description: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    { each: true },
  )
  evidenceUrls?: string[];
}

export class SellerDisputeResponseDto {
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  response: string;
}

export class ResolveDisputeDto {
  @IsEnum(DisputeResolution)
  resolution: DisputeResolution;

  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  resolutionNote: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  resolutionAmount?: number;
}

export class ListDisputesQueryDto {
  @IsOptional()
  @IsEnum(DisputeStatus)
  status?: DisputeStatus;
}
