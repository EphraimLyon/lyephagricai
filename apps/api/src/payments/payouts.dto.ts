import { IsString, Matches, MaxLength } from 'class-validator';

export class ResolveAccountDto {
  @IsString() @Matches(/^\d{2,8}$/) bankCode: string;
  @IsString() @Matches(/^\d{10}$/) accountNumber: string;
}

export class SaveAccountDto extends ResolveAccountDto {
  @IsString() @MaxLength(100) password: string;
}