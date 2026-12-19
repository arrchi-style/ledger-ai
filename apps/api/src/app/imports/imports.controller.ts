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
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { IMPORT_SOURCES, MAX_IMPORT_BYTES } from '@ledger-ai/shared/models';
import { ImportSourceDto } from './dto/import-source.dto';
import { ImportsService } from './imports.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt-auth.guard';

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
    required: ['source', 'file'],
    properties: {
      source: { type: 'string', enum: [...IMPORT_SOURCES] },
      utcOffsetMinutes: { type: 'integer', example: 480 },
      file: { type: 'string', format: 'binary' },
    },
  },
};

@ApiTags('imports')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@ApiPayloadTooLargeResponse({ description: 'File larger than 2 MB' })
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
  @ApiOkResponse({ description: '{ inserted, duplicates, errors }' })
  commit(
    @CurrentUser() user: JwtPayload,
    @UploadedFile(new ParseFilePipe()) file: UploadedStatement,
    @Body() { source, utcOffsetMinutes }: ImportSourceDto,
  ) {
    return this.imports.commit(user.sub, source, file.buffer, {
      utcOffsetMinutes,
    });
  }
}
