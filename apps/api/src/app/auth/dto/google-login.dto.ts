import { ApiProperty } from '@nestjs/swagger';
import { IsJWT } from 'class-validator';

export class GoogleLoginDto {
  /** The ID token from Google Identity Services (`credential` in its callback). */
  @ApiProperty()
  @IsJWT()
  credential!: string;
}
