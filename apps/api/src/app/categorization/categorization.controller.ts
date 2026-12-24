import type {
  CategorizationStatus,
  CategorySuggestionList,
} from '@ledger-ai/shared/models';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { Public } from '../auth/public.decorator';
import type { JwtPayload } from '../auth/jwt-auth.guard';
import { RateLimit } from '../rate-limit/rate-limit.guard';
import { AiUnavailableError } from './ai-unavailable.error';
import { CategorizationService } from './categorization.service';
import { DismissSuggestionDto } from './dto/dismiss-suggestion.dto';

const DAY_MS = 86_400_000;

/** Enough for anyone's real use (one click covers 50 names), far below what a script would try. */
const SUGGESTIONS_PER_USER_PER_DAY = 10;

/**
 * Everyone together, below Groq's free 100 requests a day: we refuse first, fast and with our own
 * message, and keep about 20 for the owner's checks. Many accounts cannot use it up either.
 */
const SUGGESTIONS_PER_DAY = 80;

@ApiTags('categorization')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@Controller('categorization')
export class CategorizationController {
  constructor(private readonly categorization: CategorizationService) {}

  /** Public: the privacy notice, read before signing up, names the provider from it. */
  @Public()
  @Get('status')
  @ApiOkResponse({
    description: 'Whether AI suggestions are on, and which provider answers',
  })
  status(): CategorizationStatus {
    return this.categorization.status();
  }

  /** The stored suggestions, no AI call: free, the page loads it on every visit. */
  @Get('suggestions')
  @ApiOkResponse({
    description:
      'Stored suggestions for descriptions still in "other", and how many names the AI has not seen',
  })
  list(@CurrentUser() user: JwtPayload): Promise<CategorySuggestionList> {
    return this.categorization.list(user.sub);
  }

  /**
   * Asks the AI about names it has not seen yet and stores the answers. A POST: it costs a
   * request to the provider, so it is an action, never something a link, a prefetch or a
   * retrying proxy should trigger. The demo is read-only (403 from the auth guard for any
   * non-GET), so it never uses the shared quota.
   */
  @Post('suggestions')
  @HttpCode(HttpStatus.OK)
  // Per user first: a request refused there does not spend the shared budget.
  @RateLimit(
    {
      name: 'ai-suggest',
      limit: SUGGESTIONS_PER_USER_PER_DAY,
      windowMs: DAY_MS,
      by: 'user',
      message: "You have used today's AI suggestions. Try again tomorrow.",
    },
    {
      name: 'ai-suggest-all',
      limit: SUGGESTIONS_PER_DAY,
      windowMs: DAY_MS,
      by: 'global',
      message: 'AI suggestions have run out for today. Try again tomorrow.',
    },
  )
  @ApiOkResponse({
    description:
      'All stored suggestions after asking about up to 50 new names (no rule is saved)',
  })
  @ApiForbiddenResponse({ description: 'The demo account is read-only' })
  @ApiTooManyRequestsResponse({
    description: "The user's or the app's daily limit is reached",
  })
  @ApiServiceUnavailableResponse({
    description: 'The AI provider cannot answer right now (quota, timeout)',
  })
  async suggest(
    @CurrentUser() user: JwtPayload,
  ): Promise<CategorySuggestionList> {
    try {
      return await this.categorization.suggestFor(user.sub);
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        throw new ServiceUnavailableException(
          'AI suggestions are temporarily unavailable. Try again later.',
        );
      }
      throw error;
    }
  }

  @Post('suggestions/dismiss')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Skipped: not shown again' })
  @ApiForbiddenResponse({ description: 'The demo account is read-only' })
  dismiss(
    @CurrentUser() user: JwtPayload,
    @Body() body: DismissSuggestionDto,
  ): Promise<void> {
    return this.categorization.dismiss(user.sub, body.description);
  }
}
