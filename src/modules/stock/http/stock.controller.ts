import { Body, Controller, ForbiddenException, Get, Inject, Param, ParseUUIDPipe, Patch, Post, Put, Query, UnauthorizedException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, Min, MinLength } from 'class-validator';
import { Permissions } from 'src/platform/auth/permissions.decorator';
import { PlatformRequest } from 'src/platform/http/request-context';
import { CurrentRequest, CurrentTenantId } from 'src/platform/http/request-context.decorators';
import { StockService } from '../application/stock.service';

class ModuleBody {
  @IsBoolean()
  enabled!: boolean;
}

class SupplierBody {
  @IsString() @MinLength(1)
  name!: string;

  @IsOptional() @IsString()
  phone?: string;

  @IsOptional() @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';

  @IsOptional() @IsString() cnpj?: string;
  @IsOptional() @IsString() tradeName?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() postalCode?: string;
  @IsOptional() @IsString() street?: string;
  @IsOptional() @IsString() number?: string;
  @IsOptional() @IsString() complement?: string;
  @IsOptional() @IsString() district?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() state?: string;
  @IsOptional() @IsString() stateRegistration?: string;
  @IsOptional() @IsString() municipalRegistration?: string;
  @IsOptional() @IsString() mainCnae?: string;
  @IsOptional() @IsString() cnaeDescription?: string;
  @IsOptional() @IsString() taxRegime?: string;
  @IsOptional() @IsString() registrationStatus?: string;
}

class MaterialBody {
  @IsString() @MinLength(1)
  name!: string;

  @IsOptional() @IsString()
  unit?: string;

  @IsOptional() @IsUUID()
  supplierId?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(365)
  leadTimeDays?: number;

  @IsOptional() @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';
}

class BalanceBody {
  @IsUUID()
  branchId!: string;

  @IsUUID()
  materialId!: string;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  minimumQty?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  informedMonthly?: number;

  @IsOptional() @IsBoolean()
  clearInformedMonthly?: boolean;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  onHand?: number;
}

class PurchaseBody {
  @IsUUID()
  branchId!: string;

  @IsUUID()
  supplierId!: string;

  @IsArray() @IsUUID('4', { each: true })
  materialIds!: string[];
}

class SendPurchaseBody {
  @IsOptional() @IsString()
  origin?: string;
}

class ReceivePurchaseBody {
  @IsOptional() @IsString()
  fiscalDocumentNo?: string;
}

class PartBody {
  @IsUUID()
  materialId!: string;

  @Type(() => Number) @IsNumber() @Min(0.0001)
  quantity!: number;
}

@Controller('stock')
export class StockController {
  constructor(@Inject(StockService) private readonly stockService: StockService) {}

  @Get('module')
  module(@CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.module(principal.tenantId);
  }

  @Permissions('stock.write')
  @Put('module')
  setModule(@Body() body: ModuleBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.setModule(principal.tenantId, principal.userId, body.enabled);
  }

  @Permissions('stock.read')
  @Get('suppliers')
  suppliers(@CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.stockService.suppliers(this.principal(tenantId, request).tenantId);
  }

  @Permissions('stock.write')
  @Post('suppliers')
  saveSupplier(@Body() body: SupplierBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.saveSupplier(principal.tenantId, principal.userId, body);
  }

  @Permissions('stock.write')
  @Patch('suppliers/:id')
  updateSupplier(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: SupplierBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.updateSupplier(principal.tenantId, principal.userId, id, body);
  }

  @Permissions('stock.read')
  @Get('materials')
  materials(@CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.stockService.materials(this.principal(tenantId, request).tenantId);
  }

  @Permissions('stock.write')
  @Post('materials')
  saveMaterial(@Body() body: MaterialBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.saveMaterial(principal.tenantId, principal.userId, body);
  }

  @Permissions('stock.write')
  @Patch('materials/:id')
  updateMaterial(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: MaterialBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.updateMaterial(principal.tenantId, principal.userId, id, body);
  }

  @Permissions('stock.read')
  @Get('balances')
  balances(@Query('branchId', new ParseUUIDPipe()) branchId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, branchId);
    return this.stockService.balances(principal.tenantId, branchId);
  }

  @Permissions('stock.write')
  @Put('balances')
  saveBalance(@Body() body: BalanceBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, body.branchId);
    return this.stockService.saveBalance(principal.tenantId, principal.userId, body);
  }

  @Permissions('stock.read')
  @Get('replenishment')
  replenishment(@Query('branchId', new ParseUUIDPipe()) branchId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, branchId);
    return this.stockService.replenishment(principal.tenantId, branchId);
  }

  @Permissions('stock.write')
  @Post('purchases')
  createPurchase(@Body() body: PurchaseBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, body.branchId);
    return this.stockService.createPurchase(principal.tenantId, principal.userId, body.branchId, body.supplierId, body.materialIds);
  }

  @Permissions('stock.read')
  @Get('purchases')
  purchases(@Query('branchId', new ParseUUIDPipe()) branchId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, branchId);
    return this.stockService.purchases(principal.tenantId, branchId);
  }

  @Permissions('purchase.quote')
  @Post('purchases/:id/send')
  send(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: SendPurchaseBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.sendPurchase(principal.tenantId, principal.userId, id, principal.branches, body.origin);
  }

  @Permissions('purchase.approve')
  @Post('purchases/:id/approve')
  approve(@Param('id', new ParseUUIDPipe()) id: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.approvePurchase(principal.tenantId, principal.userId, id, principal.branches);
  }

  @Permissions('purchase.fulfill')
  @Post('purchases/:id/receive')
  receive(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: ReceivePurchaseBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.receivePurchase(principal.tenantId, principal.userId, id, principal.branches, body.fiscalDocumentNo);
  }

  @Permissions('purchase.quote')
  @Post('purchases/:id/cancel')
  cancelPurchase(@Param('id', new ParseUUIDPipe()) id: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.cancelPurchase(principal.tenantId, id, principal.branches);
  }

  @Permissions('service_orders.read')
  @Get('service-orders/:id/parts')
  parts(@Param('id', new ParseUUIDPipe()) id: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.parts(principal.tenantId, id, principal.branches);
  }

  @Permissions('stock.write')
  @Post('service-orders/:id/parts')
  addPart(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: PartBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.stockService.addPart(principal.tenantId, principal.userId, id, body.materialId, body.quantity, principal.branches);
  }

  @Permissions('stock.write')
  @Post('service-orders/:id/parts/:partId/use')
  usePart(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('partId', new ParseUUIDPipe()) partId: string,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    const principal = this.principal(tenantId, request);
    return this.stockService.usePart(principal.tenantId, principal.userId, id, partId, principal.branches);
  }

  @Permissions('stock.write')
  @Post('service-orders/:id/parts/:partId/cancel')
  cancelPart(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('partId', new ParseUUIDPipe()) partId: string,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    const principal = this.principal(tenantId, request);
    return this.stockService.cancelPart(principal.tenantId, principal.userId, id, partId, principal.branches);
  }

  private principal(tenantId: string | null, request: PlatformRequest) {
    const user = request.requestContext.authenticatedPrincipal;
    if (!tenantId || !user) throw new UnauthorizedException('Authenticated tenant context is required.');
    return { tenantId, userId: user.userId, branches: user.effectiveBranchIds };
  }

  private branch(branches: string[], branchId: string) {
    if (!branches.includes(branchId)) throw new ForbiddenException('Requested branch is outside the authenticated branch scope.');
  }
}
