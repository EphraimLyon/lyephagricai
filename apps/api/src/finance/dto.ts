import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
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
import { TransactionCategory, TransactionType } from '@lyeph/database';

export class CreateTransactionDto {
  @IsEnum(TransactionType) type: TransactionType;
  @IsEnum(TransactionCategory) category: TransactionCategory;
  @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(999999999999) amount: number;
  @IsDateString() date: string;
  @IsOptional() @IsUUID() cropCycleId?: string;
  @IsOptional() @IsUUID() livestockBatchId?: string;
  @IsOptional() @IsString() @MaxLength(255) description?: string;
}

export class ListTransactionsQuery {
  @IsOptional() @IsEnum(TransactionType) type?: TransactionType;
  @IsOptional() @IsUUID() cropCycleId?: string;
  @IsOptional() @IsUUID() livestockBatchId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 20;
}

export class SummaryQuery {
  @IsOptional() @IsUUID() cropCycleId?: string;
  @IsOptional() @IsUUID() livestockBatchId?: string;
}