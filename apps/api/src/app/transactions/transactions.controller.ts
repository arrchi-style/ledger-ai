import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CreateCashTransactionDto } from './dto/create-cash-transaction.dto';
import {
  DescriptionCountQuery,
  FilterQuery,
  ListTransactionsQuery,
  MerchantsQuery,
  TimeZoneQuery,
} from './dto/list-transactions.query';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { TransactionsService } from './transactions.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt-auth.guard';

// Thin controller: routes, status codes, validation. Logic lives in the service.
// Ids are UUIDs (the column type): ParseUUIDPipe turns a malformed id into 400, not a DB error.
@ApiTags('transactions')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Post() // 201 by default
  @ApiCreatedResponse({ description: 'Cash transaction created' })
  createCash(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateCashTransactionDto,
  ) {
    return this.transactions.createCash(user.sub, dto);
  }

  @Get()
  @ApiOkResponse({
    description: 'Paginated feed: { items, total, page, limit }',
  })
  findAll(
    @CurrentUser() user: JwtPayload,
    @Query() query: ListTransactionsQuery,
  ) {
    return this.transactions.findAll(user.sub, query);
  }

  // Static paths are declared before ':id', otherwise "summary" would be captured as an id.
  @Get('merchants')
  @ApiOkResponse({
    description: 'Up to 8 merchant names containing the query, A→Z',
  })
  merchants(
    @CurrentUser() user: JwtPayload,
    @Query() { query }: MerchantsQuery,
  ) {
    return this.transactions.merchants(user.sub, query);
  }

  @Get('summary')
  @ApiOkResponse({
    description:
      'Spending for the filter, by category and by month; own transfers and income excluded',
  })
  @ApiBadRequestResponse({ description: 'A period that makes no sense' })
  summary(@CurrentUser() user: JwtPayload, @Query() query: FilterQuery) {
    return this.transactions.summary(user.sub, query);
  }

  @Get('months')
  @ApiOkResponse({
    description: 'Months that have data, newest first (YYYY-MM)',
  })
  months(@CurrentUser() user: JwtPayload, @Query() { tz }: TimeZoneQuery) {
    return this.transactions.months(user.sub, tz);
  }

  @Get('description-count')
  @ApiOkResponse({
    description: '{ count }: rows with exactly this description',
  })
  descriptionCount(
    @CurrentUser() user: JwtPayload,
    @Query() { description }: DescriptionCountQuery,
  ) {
    return this.transactions.countByDescription(user.sub, description);
  }

  @Get(':id')
  @ApiOkResponse()
  @ApiNotFoundResponse()
  findOne(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.transactions.findOne(user.sub, id);
  }

  @Patch(':id')
  @ApiOkResponse({ description: 'Re-categorized or marked as own transfer' })
  @ApiNotFoundResponse()
  update(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTransactionDto,
  ) {
    return this.transactions.update(user.sub, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({
    description: 'Only cash transactions can be deleted',
  })
  @ApiNotFoundResponse()
  remove(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.transactions.remove(user.sub, id);
  }
}
