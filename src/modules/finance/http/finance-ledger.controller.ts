import { Body, Controller, ForbiddenException, Get, Inject, Param, ParseUUIDPipe, Post, Put, Query, UnauthorizedException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';
import { Permissions } from 'src/platform/auth/permissions.decorator';
import { PlatformRequest } from 'src/platform/http/request-context';
import { CurrentRequest, CurrentTenantId } from 'src/platform/http/request-context.decorators';
import { FinanceLedger } from '../application/finance/finance-ledger';

class SettingsBody {
  @IsBoolean() enabled!: boolean;
  @IsBoolean() waived!: boolean;
  @IsOptional() @IsString() waiverReason?: string;
}

class ChartBody {
  @IsString() @MinLength(4) code!: string;
  @IsString() @MinLength(1) name!: string;
}

class AssignChartBody {
  @IsUUID() chartModelId!: string;
}

class AccountBody {
  @IsUUID() chartModelId!: string;
  @IsString() @MinLength(1) code!: string;
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsUUID() parentId?: string;
  @IsIn(['asset', 'liability', 'equity', 'revenue', 'expense']) nature!: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
  @IsIn(['required', 'optional', 'specific']) costCenterRule!: 'required' | 'optional' | 'specific';
  @IsBoolean() analytical!: boolean;
  @IsOptional() @IsString() referentialCode?: string;
}

class CostCenterBody {
  @IsUUID() companyId!: string;
  @IsString() @MinLength(1) code!: string;
  @IsString() @MinLength(1) name!: string;
}

class LinkCostCenterBody {
  @IsUUID() ledgerAccountId!: string;
  @IsUUID() companyId!: string;
  @IsUUID() costCenterId!: string;
}

class GroupBody {
  @IsUUID() chartModelId!: string;
  @IsIn(['revenue', 'expense']) kind!: 'revenue' | 'expense';
  @IsString() @MinLength(1) name!: string;
  @IsUUID() resultAccountId!: string;
  @IsString() @MinLength(1) cashflowName!: string;
  @IsOptional() @IsUUID() taxAccountId?: string;
  @IsOptional() @Type(() => Number) @IsNumber() irrfRate?: number;
  @IsOptional() @Type(() => Number) @IsNumber() csrfRate?: number;
  @IsOptional() @Type(() => Number) @IsNumber() issRate?: number;
  @IsOptional() @Type(() => Number) @IsNumber() inssRate?: number;
}

class ExpenseTypeBody {
  @IsString() @MinLength(1) name!: string;
  @IsIn(['fixed', 'variable']) valueKind!: 'fixed' | 'variable';
}

class BankBody {
  @IsUUID() companyId!: string;
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() bankName?: string;
  @IsOptional() @IsString() agency?: string;
  @IsOptional() @IsString() accountNumber?: string;
  @IsOptional() @IsUUID() ledgerAccountId?: string;
}

class PartnerBody {
  @IsUUID() companyId!: string;
  @IsIn(['customer', 'supplier']) partyType!: 'customer' | 'supplier';
  @IsUUID() partyId!: string;
  @IsUUID() ledgerAccountId!: string;
  @IsUUID() financeGroupId!: string;
  @IsOptional() @IsUUID() taxAccountId?: string;
  @IsOptional() @Type(() => Number) @IsNumber() irrfRate?: number;
  @IsOptional() @Type(() => Number) @IsNumber() csrfRate?: number;
  @IsOptional() @Type(() => Number) @IsNumber() issRate?: number;
  @IsOptional() @Type(() => Number) @IsNumber() inssRate?: number;
}

class ManualPayableBody {
  @IsUUID() branchId!: string;
  @IsUUID() supplierId!: string;
  @Type(() => Number) @IsNumber() amount!: number;
  @IsString() dueDate!: string;
  @IsOptional() @IsString() memo?: string;
}

class AmountBody {
  @Type(() => Number) @IsNumber() amount!: number;
}

class SettleBody {
  @IsUUID() bankAccountId!: string;
  @Type(() => Number) @IsNumber() amount!: number;
}

class ContractBody {
  @IsUUID() branchId!: string;
  @IsUUID() supplierId!: string;
  @IsUUID() expenseTypeId!: string;
  @IsOptional() @Type(() => Number) @IsNumber() amount?: number;
  @IsString() startsOn!: string;
  @IsOptional() @IsString() endsOn?: string;
  @IsIn(['ipca', 'igpm', 'inpc', 'percent']) indexKind!: 'ipca' | 'igpm' | 'inpc' | 'percent';
  @Type(() => Number) @IsNumber() indexPercent!: number;
  @IsIn(['notice', 'automatic']) renewal!: 'notice' | 'automatic';
}

@Controller('finance')
export class FinanceLedgerController {
  constructor(@Inject(FinanceLedger) private readonly ledger: FinanceLedger) {}

  @Get('module')
  module(@CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.settings(this.principal(tenantId, request).tenantId);
  }

  @Permissions('finance.master')
  @Put('module')
  setModule(@Body() body: SettingsBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.setSettings(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.read')
  @Get('companies')
  companies(@CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.companies(this.principal(tenantId, request).tenantId);
  }

  @Permissions('finance.master')
  @Put('companies/:id/chart')
  assignChart(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: AssignChartBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.assignChart(this.principal(tenantId, request).tenantId, id, body.chartModelId);
  }

  @Permissions('finance.read')
  @Get('chart-models')
  chartModels(@CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.chartModels(this.principal(tenantId, request).tenantId);
  }

  @Permissions('finance.master')
  @Post('chart-models')
  saveChart(@Body() body: ChartBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.saveChartModel(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.read')
  @Get('accounts')
  accounts(@Query('chartModelId', new ParseUUIDPipe()) chartModelId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.accounts(this.principal(tenantId, request).tenantId, chartModelId);
  }

  @Permissions('finance.master')
  @Post('accounts')
  saveAccount(@Body() body: AccountBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.saveAccount(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.read')
  @Get('cost-centers')
  costCenters(@Query('companyId', new ParseUUIDPipe()) companyId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.costCenters(this.principal(tenantId, request).tenantId, companyId);
  }

  @Permissions('finance.master')
  @Post('cost-centers')
  saveCostCenter(@Body() body: CostCenterBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.saveCostCenter(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.master')
  @Put('account-cost-centers')
  linkCostCenter(@Body() body: LinkCostCenterBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.linkCostCenter(this.principal(tenantId, request).tenantId, body);
  }

  @Permissions('finance.read')
  @Get('groups')
  groups(@Query('chartModelId', new ParseUUIDPipe()) chartModelId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.groups(this.principal(tenantId, request).tenantId, chartModelId);
  }

  @Permissions('finance.master')
  @Post('groups')
  saveGroup(@Body() body: GroupBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.saveGroup(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.read')
  @Get('expense-types')
  expenseTypes(@CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.expenseTypes(this.principal(tenantId, request).tenantId);
  }

  @Permissions('finance.master')
  @Post('expense-types')
  saveExpenseType(@Body() body: ExpenseTypeBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.saveExpenseType(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.read')
  @Get('banks')
  banks(@Query('companyId', new ParseUUIDPipe()) companyId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.banks(this.principal(tenantId, request).tenantId, companyId);
  }

  @Permissions('finance.master')
  @Post('banks')
  saveBank(@Body() body: BankBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.saveBank(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.read')
  @Get('partners')
  partner(
    @Query('companyId', new ParseUUIDPipe()) companyId: string,
    @Query('partyType') partyType: 'customer' | 'supplier',
    @Query('partyId', new ParseUUIDPipe()) partyId: string,
    @CurrentTenantId() tenantId: string | null,
    @CurrentRequest() request: PlatformRequest,
  ) {
    return this.ledger.partner(this.principal(tenantId, request).tenantId, companyId, partyType, partyId);
  }

  @Permissions('finance.master')
  @Put('partners')
  savePartner(@Body() body: PartnerBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.savePartner(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.read')
  @Get('receivables')
  receivables(@Query('branchId', new ParseUUIDPipe()) branchId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, branchId);
    return this.ledger.receivables(principal.tenantId, branchId);
  }

  @Permissions('finance.read')
  @Get('payables')
  payables(@Query('branchId', new ParseUUIDPipe()) branchId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, branchId);
    return this.ledger.payables(principal.tenantId, branchId);
  }

  @Permissions('finance.ap.write')
  @Post('payables')
  manualPayable(@Body() body: ManualPayableBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, body.branchId);
    return this.ledger.saveManualPayable(principal.tenantId, principal.userId, { ...body, memo: body.memo ?? '' });
  }

  @Permissions('finance.ap.write')
  @Post('titles/:id/complete')
  complete(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: AmountBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.completeTitle(principal.tenantId, principal.userId, id, body.amount);
  }

  @Permissions('finance.settle')
  @Post('titles/:id/settle')
  settle(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: SettleBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.settle(principal.tenantId, principal.userId, id, body.bankAccountId, body.amount);
  }

  @Permissions('finance.reconcile')
  @Post('settlements/:id/reconcile')
  reconcile(@Param('id', new ParseUUIDPipe()) id: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.ledger.reconcile(principal.tenantId, principal.userId, id);
  }

  @Permissions('finance.read')
  @Get('treasury')
  treasury(@Query('branchId', new ParseUUIDPipe()) branchId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, branchId);
    return this.ledger.treasury(principal.tenantId, branchId);
  }

  @Permissions('finance.read')
  @Get('contracts')
  contracts(@Query('branchId', new ParseUUIDPipe()) branchId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, branchId);
    return this.ledger.contracts(principal.tenantId, branchId);
  }

  @Permissions('finance.ap.write')
  @Post('contracts')
  saveContract(@Body() body: ContractBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, body.branchId);
    return this.ledger.saveContract(principal.tenantId, principal.userId, body);
  }

  @Permissions('fiscal.read')
  @Get('obligations')
  obligations(@Query('companyId', new ParseUUIDPipe()) companyId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.ledger.obligations(this.principal(tenantId, request).tenantId, companyId);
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
