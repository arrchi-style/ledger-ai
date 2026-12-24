import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  ParseFilePipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { IMPORT_FORMATS, MAX_IMPORT_BYTES } from '@ledger-ai/shared/models';
import { ImportSourceDto } from './dto/import-source.dto';
import { ImportsService } from './imports.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt-auth.guard';
import { RateLimit } from '../rate-limit/rate-limit.guard';

/** The parts of a multer file used here (avoids a dependency on @types/multer). */
interface UploadedStatement {
  readonly buffer: Buffer;
}

// No `dest` or `storage`: multer keeps the upload in memory (a Buffer) and nothing touches the
// disk. The size limit aborts the upload with 413 as soon as the stream passes it.
const statementUpload = FileInterceptor('file', {
  limits: { fileSize: MAX_IMPORT_BYTES, files: 1, fields: 5 },
});

const multipartBody = {
  schema: {
    type: 'object',
    required: ['file'],
    properties: {
      source: { type: 'string', enum: [...IMPORT_FORMATS] },
      utcOffsetMinutes: { type: 'integer', example: 480 },
      walletId: {
        type: 'string',
        format: 'uuid',
        description: 'Commit of a Monobank card: the wallet its rows go to',
      },
      file: { type: 'string', format: 'binary' },
    },
  },
};

@ApiTags('imports')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@ApiPayloadTooLargeResponse({ description: 'File larger than 2 MB' })
// Each file is a preview and a commit: 60 a minute is 30 files, more than the page sends, and
// keeps one account from keeping the database busy with heavy imports. Shared by every instance.
@RateLimit({ name: 'imports', limit: 60, windowMs: 60_000, by: 'user' })
@ApiTooManyRequestsResponse({ description: 'More than 60 imports a minute' })
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  /** Parse and compare with the database. Writes nothing. */
  @Post('preview')
  @HttpCode(HttpStatus.OK) // a computation, not a created resource
  @UseInterceptors(statementUpload)
  @ApiConsumes('multipart/form-data')
  @ApiBody(multipartBody)
  @ApiOkResponse({ description: 'Rows, duplicates and line errors' })
  preview(
    @CurrentUser() user: JwtPayload,
    @UploadedFile(new ParseFilePipe()) file: UploadedStatement,
    @Body() { source, utcOffsetMinutes }: ImportSourceDto,
  ) {
    return this.imports.preview(user.sub, source, file.buffer, {
      utcOffsetMinutes,
    });
  }

  /** Insert the new rows. Idempotent: sending the same file again inserts nothing. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(statementUpload)
  @ApiConsumes('multipart/form-data')
  @ApiBody(multipartBody)
  @ApiOkResponse({
    description:
      '{ inserted, duplicates, errors, linked?, transfers?, moved? }',
  })
  commit(
    @CurrentUser() user: JwtPayload,
    @UploadedFile(new ParseFilePipe()) file: UploadedStatement,
    @Body() { source, utcOffsetMinutes, walletId }: ImportSourceDto,
  ) {
    return this.imports.commit(
      user.sub,
      source,
      file.buffer,
      { utcOffsetMinutes },
      walletId,
    );
  }
}
