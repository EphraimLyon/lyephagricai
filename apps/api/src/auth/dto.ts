import { IsArray, IsEmail, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { RoleCode } from '@lyeph/database';

export class RegisterDto {
  @IsString() firstName: string;
  @IsString() lastName: string;
  @IsEmail() email: string;
  @IsOptional() @IsString() phone?: string;
  @MinLength(8) password: string;
  @IsArray() @IsEnum(RoleCode, { each: true }) roles: RoleCode[];
}

export class LoginDto {
  @IsString() identifier: string; // email or phone
  @IsString() password: string;
}

export class VerifyEmailDto {
  @IsString() token: string;
}

export class ResendVerificationDto {
  @IsEmail() email: string;
}