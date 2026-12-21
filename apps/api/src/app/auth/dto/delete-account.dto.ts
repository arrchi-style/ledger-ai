import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** The proof: the password when the account has one, else its email typed by hand. */
export class DeleteAccountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;

  @ApiPropertyOptional({ example: 'me@example.com' })
  @IsOptional()
  @IsString()
  @MaxLength(320)
  email?: string;
}
