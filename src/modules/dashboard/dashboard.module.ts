import { Module } from '@nestjs/common';
import { TenantModule } from 'src/modules/tenant/tenant.module';
import { DashboardService } from './application/dashboard.service';
import { ExpeditionBoardService } from './application/expedition-board.service';
import { FloorBoardService } from './application/floor-board.service';
import { DashboardController } from './http/dashboard.controller';
import { PublicExpeditionBoardController } from './http/public-expedition-board.controller';
import { PublicFloorBoardController } from './http/public-floor-board.controller';

@Module({
  imports: [TenantModule],
  controllers: [DashboardController, PublicFloorBoardController, PublicExpeditionBoardController],
  providers: [DashboardService, FloorBoardService, ExpeditionBoardService],
  exports: [ExpeditionBoardService],
})
export class DashboardModule {}
