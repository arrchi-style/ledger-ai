import { ApiProperty } from '@nestjs/swagger';
import type { DismissSuggestionRequest } from '@ledger-ai/shared/models';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class DismissSuggestionDto implements DismissSuggestionRequest {
  @ApiProperty({ example: 'Warung Bu Rah' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description!: string;
}
