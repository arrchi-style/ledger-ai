import { ApiProperty } from '@nestjs/swagger';
import { IMPORT_SOURCES, type ImportSource } from '@ledger-ai/shared/models';
import { IsIn } from 'class-validator';

/** The non-file part of the multipart form. */
export class ImportSourceDto {
  @ApiProperty({ enum: IMPORT_SOURCES, example: 'monobank' })
  @IsIn(IMPORT_SOURCES)
  source!: ImportSource;
}
