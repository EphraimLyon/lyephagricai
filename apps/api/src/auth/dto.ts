import { IsArray, IsEmail, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { RoleCode } from '@lyeph/database';

export class RegisterDto {
  @IsString() firstName: string;
  @IsString() lastName: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() phone?: string;
  @MinLength(8) password: string;
  @IsArray() @IsEnum(RoleCode, { each: true }) roles: RoleCode[];
}

export class LoginDto {
  @IsString() identifier: string; // email or phone
  @IsString() password: string;
}
