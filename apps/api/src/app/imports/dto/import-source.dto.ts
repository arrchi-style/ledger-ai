import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IMPORT_FORMATS,
  type ImportFormat,
  UTC_OFFSET_MINUTES,
} from '@ledger-ai/shared/models';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/** The non-file part of the multipart form. */
export class ImportSourceDto {
  /**
   * The file's format (a bank, or 'binance-p2p'). Optional: without it the server recognizes it
   * from the file's header row.
   */
  @ApiPropertyOptional({ enum: IMPORT_FORMATS, example: 'wise' })
  @IsOptional()
  @IsIn(IMPORT_FORMATS)
  source?: ImportFormat;

  /** Multipart fields arrive as strings: @Type turns "480" into 480 before validation. */
  @ApiPropertyOptional({
    description:
      "Offset of the statement's times from UTC, in minutes (Binance, Wise)",
    example: 480,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(UTC_OFFSET_MINUTES.min)
  @Max(UTC_OFFSET_MINUTES.max)
  utcOffsetMinutes?: number;

  /**
   * Commit of a Monobank card statement: the wallet its rows go to, stored rows of the file
   * included. Absent: the one the preview suggested, if any.
   */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  walletId?: string;
}
