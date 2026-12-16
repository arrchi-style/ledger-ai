import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AssetsModule } from './assets/assets.module';
import { AuthModule } from './auth/auth.module';

@Module({
  imports: [AuthModule, AssetsModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
