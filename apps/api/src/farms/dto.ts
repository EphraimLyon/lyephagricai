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
