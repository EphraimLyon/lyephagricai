import { PartialType } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { CropCycleStatus, CropRecordType } from '@lyeph/database';

export class CreateCropCycleDto {
  @IsString() cropName: string;
  @IsOptional() @IsString() variety?: string;
  @IsDateString() plantingDate: string;
  @IsOptional() @IsDateString() expectedHarvestDate?: string;
}

export class UpdateCropCycleDto extends PartialType(CreateCropCycleDto) {
  @IsOptional() @IsEnum(CropCycleStatus) status?: CropCycleStatus;
  @IsOptional() @IsDateString() actualHarvestDate?: string;
  @IsOptional() @IsNumber() @Min(0) yieldQuantity?: number;
  @IsOptional() @IsString() yieldUnit?: string;
}

export class CreateCropRecordDto {
  @IsEnum(CropRecordType) type: CropRecordType;
  @IsDateString() date: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsNumber() @Min(0) quantity?: number;
  @IsOptional() @IsString() unit?: string;
}