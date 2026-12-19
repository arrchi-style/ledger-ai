import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IMPORT_SOURCES,
  type ImportSource,
  UTC_OFFSET_MINUTES,
} from '@ledger-ai/shared/models';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

/** The non-file part of the multipart form. */
export class ImportSourceDto {
  /** Optional: without it the server recognizes the bank from the file's header row. */
  @ApiPropertyOptional({ enum: IMPORT_SOURCES, example: 'wise' })
  @IsOptional()
  @IsIn(IMPORT_SOURCES)
  source?: ImportSource;

  /** Multipart fields arrive as strings: @Type turns "480" into 480 before validation. */
  @ApiPropertyOptional({
    description:
      "Offset of the statement's times from UTC, in minutes (Binance)",
    example: 480,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(UTC_OFFSET_MINUTES.min)
  @Max(UTC_OFFSET_MINUTES.max)
  utcOffsetMinutes?: number;
}
