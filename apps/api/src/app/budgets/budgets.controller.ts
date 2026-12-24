import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Put,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { MonthlyBudget } from '@ledger-ai/shared/models';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt-auth.guard';
import { BudgetsRepository } from './budgets.repository';
import { BudgetMonthParam, SaveBudgetDto } from './dto/save-budget.dto';

/**
 * Monthly budgets, "from this month on". No service layer: storage is the whole job; the budget
 * of a month (budgetFor) and its pace (budgetStatus) are pure functions in shared/models.
 * Read-only for the demo through JwtAuthGuard, like every non-GET endpoint.
 */
@ApiTags('budgets')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@Controller('budgets')
export class BudgetsController {
  constructor(private readonly repository: BudgetsRepository) {}

  @Get()
  @ApiOkResponse({ description: 'Budgets, oldest start first' })
  list(@CurrentUser() user: JwtPayload): Promise<MonthlyBudget[]> {
    return this.repository.list(user.sub);
  }

  /** Upsert: PUT the same month again to change its amount or currency. */
  @Put(':fromMonth')
  @ApiOkResponse({ description: 'The saved budget' })
  @ApiBadRequestResponse({ description: 'A malformed month or amount' })
  save(
    @CurrentUser() user: JwtPayload,
    @Param() { fromMonth }: BudgetMonthParam,
    @Body() { amountMinor, currency }: SaveBudgetDto,
  ): Promise<MonthlyBudget> {
    return this.repository.save(user.sub, { fromMonth, amountMinor, currency });
  }

  @Delete(':fromMonth')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description: 'Deleted; the budget before it (if any) holds again',
  })
  @ApiNotFoundResponse()
  async remove(
    @CurrentUser() user: JwtPayload,
    @Param() { fromMonth }: BudgetMonthParam,
  ): Promise<void> {
    if (!(await this.repository.delete(user.sub, fromMonth)))
      throw new NotFoundException(`No budget from ${fromMonth}`);
  }
}
