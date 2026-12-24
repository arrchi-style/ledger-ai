import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  MAX_WALLET_NAME_LENGTH,
  SOURCE_IDS,
  type SourceId,
} from '@ledger-ai/shared/models';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

/** " Mono Black " and "Mono Black" are one name: the unique index sees what is stored. */
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** ISO 4217 code or a crypto ticker, as statements give them ('UAH', 'USDT'). */
export const WALLET_CURRENCY_PATTERN = /^[A-Z0-9]{2,10}$/;

export class WalletNameDto {
  @ApiProperty({ example: 'Mono Black', maxLength: MAX_WALLET_NAME_LENGTH })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_WALLET_NAME_LENGTH)
  name!: string;
}

export class CreateWalletDto extends WalletNameDto {
  @ApiProperty({ enum: SOURCE_IDS, example: 'monobank' })
  @IsIn(SOURCE_IDS)
  source!: SourceId;

  @ApiPropertyOptional({
    example: 'UAH',
    nullable: true,
    description:
      'Required for a bank or exchange wallet; null for cash (any currency)',
  })
  @IsOptional()
  @IsString()
  @Matches(WALLET_CURRENCY_PATTERN)
  currency?: string | null;
}
