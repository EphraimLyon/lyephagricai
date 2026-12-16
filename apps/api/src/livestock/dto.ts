import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { LivestockRecordType, LivestockStatus, LivestockType } from '@lyeph/database';

export class CreateBatchDto {
  @IsString() @MaxLength(100) name: string;
  @IsEnum(LivestockType) type: LivestockType;
  @IsOptional() @IsString() @MaxLength(100) breed?: string;
  @IsInt() @Min(1) @Max(1000000) initialCount: number;
  @IsDateString() acquiredDate: string;
  @IsOptional() @IsString() @MaxLength(150) source?: string;
}

export class UpdateBatchDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(100) breed?: string;
  @IsOptional() @IsEnum(LivestockStatus) status?: LivestockStatus;
}

export class CreateLivestockRecordDto {
  @IsEnum(LivestockRecordType) type: LivestockRecordType;
  @IsDateString() date: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000000) count?: number;
  @IsOptional() @IsNumber() @Min(0) quantity?: number;
  @IsOptional() @IsString() @MaxLength(30) unit?: string;
  @IsOptional() @IsString() @MaxLength(255) notes?: string;
}