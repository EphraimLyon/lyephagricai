import { PartialType } from '@nestjs/swagger';
import { IsEnum, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { FarmType, Ownership } from '@lyeph/database';

export class CreateFarmDto {
  @IsString() name: string;
  @IsString() state: string;
  @IsOptional() @IsString() lga?: string;
  @IsOptional() @IsString() address?: string;
  @IsNumber() @Min(0.01) sizeHectares: number;
  @IsEnum(FarmType) farmType: FarmType;
  @IsEnum(Ownership) ownership: Ownership;
  @IsOptional() @IsLatitude() latitude?: number;
  @IsOptional() @IsLongitude() longitude?: number;
}

export class UpdateFarmDto extends PartialType(CreateFarmDto) {}

export class CreatePlotDto {
  @IsString() name: string;
  @IsNumber() @Min(0.01) sizeHectares: number;
  @IsOptional() @IsString() soilType?: string;
  @IsOptional() @IsString() irrigation?: string;
}

export class UpdatePlotDto extends PartialType(CreatePlotDto) {}