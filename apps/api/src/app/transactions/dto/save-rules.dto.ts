import { ApiProperty } from '@nestjs/swagger';
import {
  MAX_RULES_PER_BATCH,
  type SaveRulesRequest,
} from '@ledger-ai/shared/models';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { SaveRuleDto } from './save-rule.dto';

export class SaveRulesDto implements SaveRulesRequest {
  @ApiProperty({ type: [SaveRuleDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RULES_PER_BATCH)
  @ValidateNested({ each: true })
  @Type(() => SaveRuleDto)
  rules!: SaveRuleDto[];
}
