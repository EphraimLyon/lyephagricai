import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsPositive,
  Max,
  Min,
} from 'class-validator';

export class GhsWave5CropYieldDto {
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsPositive()
  selected_plot_area_ha: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(1)
  @Max(100)
  s11fq3: number;

  @Type(() => Number)
  @IsInt()
  @IsPositive()
  cropcode: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(6)
  zone: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsIn([1, 2])
  s11fq4: number;
}
