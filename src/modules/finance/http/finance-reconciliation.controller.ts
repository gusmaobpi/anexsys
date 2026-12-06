import { Body, Controller, ForbiddenException, Get, Inject, Param, ParseUUIDPipe, Post, Put, Query, UnauthorizedException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min, MinLength } from 'class-validator';
import { Permissions } from 'src/platform/auth/permissions.decorator';
import { PlatformRequest } from 'src/platform/http/request-context';
import { CurrentRequest, CurrentTenantId } from 'src/platform/http/request-context.decorators';
import { STATEMENT_ENTRY_KINDS } from '../application/finance/finance-reconciliation.rules';
import { FinanceReconciliation } from '../application/finance/finance-reconciliation';

class RuleBody {
  @IsString() historyCode!: string;
  @IsIn(['in', 'out', 'both']) direction!: 'in' | 'out' | 'both';
  @IsIn(['match', 'generate']) action!: 'match' | 'generate';
  @IsIn([...STATEMENT_ENTRY_KINDS]) entryKind!: string;
  @IsBoolean() auto!: boolean;
  @Type(() => Number) @IsInt() @Min(0) @Max(5) toleranceDays!: number;
  @IsOptional() @IsUUID() financeGroupId?: string;
  @IsOptional() @IsUUID() ledgerAccountId?: string;
}

class BankImportBody {
  @IsUUID() bankAccountId!: string;
  @IsUUID() branchId!: string;
  @IsString() @MinLength(240) content!: string;
  @IsOptional() @IsString() fileName?: string;
}

class CardImportBody {
  @IsUUID() branchId!: string;
  @IsString() @MinLength(8) content!: string;
}

class CardSettingsBody {
  @Type(() => Number) @IsInt() @Min(0) @Max(5) toleranceDays!: number;
}

class SettlementMatchBody {
  @IsUUID() settlementId!: string;
}

class PaymentMatchBody {
  @IsUUID() paymentId!: string;
}

@Controller('finance/reconciliation')
export class FinanceReconciliationController {
  constructor(@Inject(FinanceReconciliation) private readonly reconciliation: FinanceReconciliation) {}

  @Permissions('finance.read')
  @Get('banks')
  banks(@CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.reconciliation.banks(principal.tenantId, principal.branches);
  }

  @Permissions('finance.read')
  @Get('rules')
  rules(@CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.reconciliation.rules(this.principal(tenantId, request).tenantId);
  }

  @Permissions('finance.master')
  @Post('rules')
  saveRule(@Body() body: RuleBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.reconciliation.saveRule(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.read')
  @Get('bank')
  bank(@Query('bankAccountId', new ParseUUIDPipe()) bankAccountId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    return this.reconciliation.bankBoard(this.principal(tenantId, request).tenantId, bankAccountId);
  }

  @Permissions('finance.statement.import')
  @Post('bank/import')
  importBank(@Body() body: BankImportBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, body.branchId);
    return this.reconciliation.importBank(principal.tenantId, principal.userId, body);
  }

  @Permissions('finance.reconcile')
  @Post('bank/lines/:id/match')
  matchBank(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: SettlementMatchBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.reconciliation.matchBank(principal.tenantId, principal.userId, id, body.settlementId);
  }

  @Permissions('finance.reconcile')
  @Post('bank/lines/:id/confirm')
  confirmBank(@Param('id', new ParseUUIDPipe()) id: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.reconciliation.confirmBank(principal.tenantId, principal.userId, id);
  }

  @Permissions('finance.read')
  @Get('card')
  card(@Query('branchId', new ParseUUIDPipe()) branchId: string, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, branchId);
    return this.reconciliation.cardBoard(principal.tenantId, branchId);
  }

  @Permissions('finance.master')
  @Put('card/settings')
  cardSettings(@Body() body: CardSettingsBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.reconciliation.saveCardSettings(principal.tenantId, principal.userId, body.toleranceDays);
  }

  @Permissions('finance.statement.import')
  @Post('card/import')
  importCard(@Body() body: CardImportBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    this.branch(principal.branches, body.branchId);
    return this.reconciliation.importCard(principal.tenantId, principal.userId, body.branchId, body.content);
  }

  @Permissions('finance.reconcile')
  @Post('card/lines/:id/match')
  matchCard(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: PaymentMatchBody, @CurrentTenantId() tenantId: string | null, @CurrentRequest() request: PlatformRequest) {
    const principal = this.principal(tenantId, request);
    return this.reconciliation.matchCard(principal.tenantId, principal.userId, id, body.paymentId);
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
