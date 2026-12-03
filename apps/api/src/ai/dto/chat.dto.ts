
import { Transform } from 'class-transformer';
import {
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class ChatDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2, {
    message: 'Please enter a question containing at least 2 characters.',
  })
  @MaxLength(4000, {
    message: 'Your question cannot exceed 4000 characters.',
  })
  message: string;
}
