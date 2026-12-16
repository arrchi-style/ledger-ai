import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, ValidateNested } from 'class-validator';
import { CreateAssetDto } from './create-asset.dto';
import { AddressDto } from './address.dto';

// PartialType copies fields + validators and makes them optional (@IsOptional).
// From @nestjs/swagger (not @nestjs/mapped-types) so Swagger metadata is copied too.
// GOTCHA: PartialType is SHALLOW: nested AddressDto would still require city/street.
// So `address` is omitted and re-declared with a partial nested DTO.
export class UpdateAddressDto extends PartialType(AddressDto) {}

export class UpdateAssetDto extends PartialType(OmitType(CreateAssetDto, ['address'] as const)) {
  @ApiPropertyOptional({ type: UpdateAddressDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateAddressDto)
  address?: UpdateAddressDto;
}
