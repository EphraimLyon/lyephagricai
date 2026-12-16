import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { LISTING_UNITS } from '@lyeph/shared';

export class CreateListingDto {
  @IsString() @MaxLength(100) cropName: string;
  @IsOptional() @IsIn(['CROP', 'LIVESTOCK']) kind?: 'CROP' | 'LIVESTOCK';
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsIn(LISTING_UNITS) unit: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(1000000000) quantity: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(999999999999) pricePerUnit: number;
  @IsString() @MaxLength(60) state: string;
  @IsOptional() @IsString() @MaxLength(80) lga?: string;
  @IsOptional() @IsUUID() farmId?: string;
}

export class UpdateListingDto {
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(999999999999) pricePerUnit?: number;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsIn(['ACTIVE', 'CLOSED']) status?: 'ACTIVE' | 'CLOSED';
}

export class CreateRequestDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(1000000000) quantity: number;
  @IsOptional() @IsString() @MaxLength(500) message?: string;
}

export class ListListingsQuery {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsString() @MaxLength(60) state?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit: number = 12;
}

export class AcceptRequestDto {
  @IsOptional() @IsBoolean() recordIncome?: boolean;
}