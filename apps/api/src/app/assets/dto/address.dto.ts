import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class AddressDto {
  @ApiProperty({ example: 'Kyiv' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city!: string;

  @ApiProperty({ example: 'Khreshchatyk 1' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  street!: string;

  @ApiPropertyOptional({ example: '01001' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  zip?: string;
}
