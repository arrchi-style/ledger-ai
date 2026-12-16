import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  Min,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ASSET_TYPES, type AssetType } from '../entities/asset.entity';
import { AddressDto } from './address.dto';

// DTO is a CLASS (not an interface): decorators need a runtime value,
// and ValidationPipe uses class-transformer to turn the plain JSON body into this class.
export class CreateAssetDto {
  @ApiProperty({ example: 'Business Center Alpha' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiProperty({ enum: ASSET_TYPES, example: 'office' })
  @IsIn(ASSET_TYPES)
  type!: AssetType;

  // A nested object needs BOTH decorators:
  // @Type: which class to instantiate (otherwise it stays a plain object),
  // @ValidateNested: run the validators of that class.
  @ApiProperty({ type: AddressDto })
  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;

  @ApiProperty({ example: 1250.5, description: 'Area in square meters' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  areaSqm!: number;

  @ApiProperty({ example: 2500000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  purchasePrice!: number;
}
