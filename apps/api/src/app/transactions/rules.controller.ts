import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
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
import {
  apiErrorBody,
  type SaveRuleResult,
  type TransactionRule,
} from '@ledger-ai/shared/models';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt-auth.guard';
import { SaveRuleDto } from './dto/save-rule.dto';
import { TransactionsRepository } from './transactions.repository';

/**
 * Description rules. No service layer: the only business rule ("a rule must change something")
 * fits in one line, and the atomic save-and-apply lives in the repository.
 */
@ApiTags('rules')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@Controller('rules')
export class RulesController {
  constructor(private readonly repository: TransactionsRepository) {}

  @Get()
  @ApiOkResponse({ description: 'Rules, by description A→Z' })
  list(@CurrentUser() user: JwtPayload): Promise<TransactionRule[]> {
    return this.repository.listRules(user.sub);
  }

  /** Upsert: saving the same description again merges into the existing rule. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'The rule and how many existing transactions it changed',
  })
  @ApiBadRequestResponse({ description: 'The rule changes nothing' })
  save(
    @CurrentUser() user: JwtPayload,
    @Body() { description, category, isTransfer }: SaveRuleDto,
  ): Promise<SaveRuleResult> {
    if (category === undefined && isTransfer === undefined) {
      throw new BadRequestException(
        apiErrorBody(
          400,
          'rule-changes-nothing',
          'A rule must set a category, the own-transfer flag, or both',
        ),
      );
    }
    return this.repository.saveRule(user.sub, description, {
      category,
      isTransfer,
    });
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description: 'Deleted; transactions it changed keep their values',
  })
  @ApiNotFoundResponse()
  async remove(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    if (!(await this.repository.deleteRule(user.sub, id))) {
      throw new NotFoundException(`Rule ${id} not found`);
    }
  }
}
