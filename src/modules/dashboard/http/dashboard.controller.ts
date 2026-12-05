import { Controller, Get, Inject, Post, Query, ParseUUIDPipe, UnauthorizedException } from '@nestjs/common';
import { PlatformRequest } from 'src/platform/http/request-context';
import { CurrentRequest, CurrentTenantId } from 'src/platform/http/request-context.decorators';
import { DashboardService } from '../application/dashboard.service';
import { FloorBoardService } from '../application/floor-board.service';

@Controller('dashboard')
export class DashboardController {
  constructor(
    @Inject(DashboardService)
    private readonly dashboardService: DashboardService,
    @Inject(FloorBoardService)
    private readonly floorBoardService: FloorBoardService,
  ) {}

  @Get('home')
  async home(
    @Query('branchId', new ParseUUIDPipe()) branchId: string,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    const principal = request.requestContext.authenticatedPrincipal;
    if (!tenantId || !principal) {
      throw new UnauthorizedException('Authenticated tenant context is required.');
    }
    if (!principal.effectiveBranchIds.includes(branchId)) {
      throw new UnauthorizedException('Filial fora do seu acesso.');
    }
    return this.dashboardService.home(tenantId, branchId);
  }

  @Get('floor-board')
  async floorBoard(
    @Query('branchId', new ParseUUIDPipe()) branchId: string,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    const principal = this.principal(tenantId, request, branchId);
    return this.floorBoardService.openForBranch(principal.tenantId, branchId, principal.userId);
  }

  @Post('floor-board/code')
  async rotateFloorBoard(
    @Query('branchId', new ParseUUIDPipe()) branchId: string,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    const principal = this.principal(tenantId, request, branchId);
    return this.floorBoardService.rotate(principal.tenantId, branchId, principal.userId);
  }

  private principal(tenantId: string | null, request: PlatformRequest, branchId: string) {
    const principal = request.requestContext.authenticatedPrincipal;
    if (!tenantId || !principal) {
      throw new UnauthorizedException('Authenticated tenant context is required.');
    }
    if (!principal.effectiveBranchIds.includes(branchId)) {
      throw new UnauthorizedException('Filial fora do seu acesso.');
    }
    return { tenantId, userId: principal.userId };
  }
}
