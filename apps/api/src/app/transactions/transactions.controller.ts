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
  ListTransactionsQuery,
  MerchantsQuery,
  MonthQuery,
} from './dto/list-transactions.query';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { TransactionsService } from './transactions.service';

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
  createCash(@Body() dto: CreateCashTransactionDto) {
    return this.transactions.createCash(dto);
  }

  @Get()
  @ApiOkResponse({
    description: 'Paginated feed: { items, total, page, limit }',
  })
  findAll(@Query() query: ListTransactionsQuery) {
    return this.transactions.findAll(query);
  }

  // Static paths are declared before ':id', otherwise "summary" would be captured as an id.
  @Get('merchants')
  @ApiOkResponse({
    description: 'Up to 8 merchant names containing the query, A→Z',
  })
  merchants(@Query() { query }: MerchantsQuery) {
    return this.transactions.merchants(query);
  }

  @Get('summary')
  @ApiOkResponse({ description: 'Spending by category, transfers excluded' })
  summary(@Query() { month }: MonthQuery) {
    return this.transactions.summary(month);
  }

  @Get(':id')
  @ApiOkResponse()
  @ApiNotFoundResponse()
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.transactions.findOne(id);
  }

  @Patch(':id')
  @ApiOkResponse({ description: 'Re-categorized or marked as own transfer' })
  @ApiNotFoundResponse()
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTransactionDto,
  ) {
    return this.transactions.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({
    description: 'Only cash transactions can be deleted',
  })
  @ApiNotFoundResponse()
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.transactions.remove(id);
  }
}
