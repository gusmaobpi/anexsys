import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Query, UnauthorizedException } from '@nestjs/common';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PlatformRequest } from 'src/platform/http/request-context';
import { CurrentRequest, CurrentTenantId } from 'src/platform/http/request-context.decorators';
import { DashboardService } from '../application/dashboard.service';
import { ExpeditionBoardService } from '../application/expedition-board.service';
import { FloorBoardService } from '../application/floor-board.service';

class ExpeditionCallBody {
  @IsUUID()
  serviceOrderId!: string;
}

class CloseExpeditionCallBody {
  @IsOptional()
  @IsIn(['delivered', 'cancelled'])
  reason?: 'delivered' | 'cancelled';
}

@Controller('dashboard')
export class DashboardController {
  constructor(
    @Inject(DashboardService)
    private readonly dashboardService: DashboardService,
    @Inject(FloorBoardService)
    private readonly floorBoardService: FloorBoardService,
    @Inject(ExpeditionBoardService)
    private readonly expeditionBoardService: ExpeditionBoardService,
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

  @Get('expedition-board')
  async expeditionBoard(
    @Query('branchId', new ParseUUIDPipe()) branchId: string,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    const principal = this.principal(tenantId, request, branchId);
    return this.expeditionBoardService.openForBranch(principal.tenantId, branchId, principal.userId);
  }

  @Post('expedition-board/code')
  async rotateExpeditionBoard(
    @Query('branchId', new ParseUUIDPipe()) branchId: string,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    const principal = this.principal(tenantId, request, branchId);
    return this.expeditionBoardService.rotate(principal.tenantId, branchId, principal.userId);
  }

  @Post('expedition-board/calls')
  async callExpedition(
    @Query('branchId', new ParseUUIDPipe()) branchId: string,
    @Body() body: ExpeditionCallBody,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    const principal = this.principal(tenantId, request, branchId);
    return this.expeditionBoardService.call(principal.tenantId, branchId, body.serviceOrderId, principal.userId);
  }

  @Post('expedition-board/calls/:serviceOrderId/close')
  async closeExpeditionCall(
    @Query('branchId', new ParseUUIDPipe()) branchId: string,
    @Param('serviceOrderId', new ParseUUIDPipe()) serviceOrderId: string,
    @Body() body: CloseExpeditionCallBody,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    const principal = this.principal(tenantId, request, branchId);
    return this.expeditionBoardService.close(principal.tenantId, branchId, serviceOrderId, body.reason ?? 'cancelled');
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
