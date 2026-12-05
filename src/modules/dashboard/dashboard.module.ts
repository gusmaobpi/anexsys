import { Module } from '@nestjs/common';
import { TenantModule } from 'src/modules/tenant/tenant.module';
import { DashboardService } from './application/dashboard.service';
import { FloorBoardService } from './application/floor-board.service';
import { DashboardController } from './http/dashboard.controller';
import { PublicFloorBoardController } from './http/public-floor-board.controller';

@Module({
  imports: [TenantModule],
  controllers: [DashboardController, PublicFloorBoardController],
  providers: [DashboardService, FloorBoardService],
})
export class DashboardModule {}
