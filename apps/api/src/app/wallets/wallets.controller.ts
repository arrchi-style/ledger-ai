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
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Wallet } from '@ledger-ai/shared/models';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt-auth.guard';
import { CreateWalletDto, WalletNameDto } from './dto/wallet.dto';
import { WalletsService } from './wallets.service';

/** Cards and balances rows belong to. Read-only for the demo through JwtAuthGuard. */
@ApiTags('wallets')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@Controller('wallets')
export class WalletsController {
  constructor(private readonly wallets: WalletsService) {}

  @Get()
  @ApiOkResponse({ description: 'Wallets, by name' })
  list(@CurrentUser() user: JwtPayload): Promise<Wallet[]> {
    return this.wallets.list(user.sub);
  }

  @Post()
  @ApiCreatedResponse({ description: 'The new wallet' })
  @ApiBadRequestResponse({ description: 'A bad name, source or currency' })
  @ApiConflictResponse({ description: 'wallet-name-taken' })
  create(
    @CurrentUser() user: JwtPayload,
    @Body() { source, currency, name }: CreateWalletDto,
  ): Promise<Wallet> {
    return this.wallets.create(user.sub, {
      source,
      currency: currency ?? null,
      name,
    });
  }

  @Patch(':id')
  @ApiOkResponse({ description: 'The renamed wallet' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'wallet-name-taken' })
  rename(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { name }: WalletNameDto,
  ): Promise<Wallet> {
    return this.wallets.rename(user.sub, id, name);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description: 'Deleted; its rows stay, without a wallet',
  })
  @ApiNotFoundResponse()
  remove(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.wallets.remove(user.sub, id);
  }
}
