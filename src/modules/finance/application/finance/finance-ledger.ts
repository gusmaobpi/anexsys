import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { DomainValidationError } from 'src/shared/errors/domain-validation.error';
import { addMonths, installmentDates, money, retentionAmount, type RetentionRates } from './finance-ledger.rules';

type Party = 'customer' | 'supplier';
type Queryable = { query: (sql: string, params?: unknown[]) => Promise<unknown[]> };

@Injectable()
export class FinanceLedger {
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  async settings(tenantId: string) {
    const rows = await this.rows<{ enabled: boolean; waived: boolean; waiverReason: string | null }>(
      `SELECT enabled, segregation_waived AS "waived", waiver_reason AS "waiverReason"
         FROM finance_settings WHERE tenant_id = $1`,
      [tenantId],
    );
    return { enabled: rows[0]?.enabled === true, waived: rows[0]?.waived === true, waiverReason: rows[0]?.waiverReason ?? '' };
  }

  async setSettings(tenantId: string, actorUserId: string, input: { enabled: boolean; waived: boolean; waiverReason?: string }) {
    if (input.waived && !(input.waiverReason ?? '').trim()) {
      throw new DomainValidationError('Informe o motivo da dispensa de segregação.');
    }
    await this.dataSource.query(
      `INSERT INTO finance_settings (tenant_id, enabled, segregation_waived, waiver_reason, updated_at, updated_by)
       VALUES ($1, $2, $3, $4, now(), $5)
       ON CONFLICT (tenant_id) DO UPDATE
         SET enabled = EXCLUDED.enabled, segregation_waived = EXCLUDED.segregation_waived,
             waiver_reason = EXCLUDED.waiver_reason, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [tenantId, input.enabled, input.waived, input.waived ? input.waiverReason?.trim() : null, actorUserId],
    );
    await this.dataSource.query(
      `UPDATE tenant_modules SET is_enabled = $2, updated_at = now(), updated_by = $3
        WHERE tenant_id = $1 AND code = 'finance'`,
      [tenantId, input.enabled, actorUserId],
    );
    return this.settings(tenantId);
  }

  async chartModels(tenantId: string) {
    return this.rows(`SELECT id, code, name FROM chart_models WHERE tenant_id = $1 ORDER BY code`, [tenantId]);
  }

  async saveChartModel(tenantId: string, actorUserId: string, input: { code: string; name: string }) {
    const code = input.code.replace(/\D/g, '');
    if (!/^\d{4}$/.test(code)) throw new DomainValidationError('O código do plano tem 4 dígitos.');
    if (!input.name.trim()) throw new DomainValidationError('Informe o nome do plano.');
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO chart_models (id, tenant_id, code, name, created_by) VALUES ($1,$2,$3,$4,$5)`,
      [id, tenantId, code, input.name.trim(), actorUserId],
    );
    return { id, code, name: input.name.trim() };
  }

  async companies(tenantId: string) {
    return this.rows(
      `SELECT id, legal_name AS "legalName", chart_model_id AS "chartModelId"
         FROM companies WHERE tenant_id = $1 AND is_deleted = false ORDER BY legal_name`,
      [tenantId],
    );
  }

  async assignChart(tenantId: string, companyId: string, chartModelId: string) {
    await this.requireChart(tenantId, chartModelId);
    const rows = await this.dataSource.query(
      `UPDATE companies SET chart_model_id = $3, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [tenantId, companyId, chartModelId],
    );
    if (!rows[0]) throw new DomainValidationError('Empresa não encontrada.');
    return { companyId, chartModelId };
  }

  async accounts(tenantId: string, chartModelId: string) {
    await this.requireChart(tenantId, chartModelId);
    return this.rows(
      `SELECT id, code, name, parent_id AS "parentId", nature, cost_center_rule AS "costCenterRule",
              analytical, referential_code AS "referentialCode"
         FROM ledger_accounts WHERE tenant_id = $1 AND chart_model_id = $2 ORDER BY code`,
      [tenantId, chartModelId],
    );
  }

  async saveAccount(tenantId: string, actorUserId: string, input: {
    chartModelId: string; code: string; name: string; parentId?: string | null; nature: string;
    costCenterRule: string; analytical: boolean; referentialCode?: string | null;
  }) {
    await this.requireChart(tenantId, input.chartModelId);
    const natures = ['asset', 'liability', 'equity', 'revenue', 'expense'];
    const rules = ['required', 'optional', 'specific'];
    if (!natures.includes(input.nature)) throw new DomainValidationError('Informe a natureza da conta.');
    if (!rules.includes(input.costCenterRule)) throw new DomainValidationError('Informe a regra do centro de custo.');
    if (!input.code.trim() || !input.name.trim()) throw new DomainValidationError('Informe código e nome da conta.');
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO ledger_accounts (
         id, tenant_id, chart_model_id, code, name, parent_id, nature, cost_center_rule, analytical, referential_code, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, tenantId, input.chartModelId, input.code.trim(), input.name.trim(), input.parentId || null, input.nature, input.costCenterRule, input.analytical, input.referentialCode?.trim() || null, actorUserId],
    );
    return { id };
  }

  async costCenters(tenantId: string, companyId: string) {
    return this.rows(
      `SELECT id, code, name, status FROM cost_centers WHERE tenant_id = $1 AND company_id = $2 ORDER BY code`,
      [tenantId, companyId],
    );
  }

  async saveCostCenter(tenantId: string, actorUserId: string, input: { companyId: string; code: string; name: string }) {
    if (!input.code.trim() || !input.name.trim()) throw new DomainValidationError('Informe código e nome do centro de custo.');
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO cost_centers (id, tenant_id, company_id, code, name, created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, tenantId, input.companyId, input.code.trim(), input.name.trim(), actorUserId],
    );
    return { id };
  }

  async linkCostCenter(tenantId: string, input: { ledgerAccountId: string; companyId: string; costCenterId: string }) {
    await this.dataSource.query(
      `INSERT INTO account_cost_centers (id, tenant_id, ledger_account_id, company_id, cost_center_id)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (ledger_account_id, company_id)
       DO UPDATE SET cost_center_id = EXCLUDED.cost_center_id`,
      [randomUUID(), tenantId, input.ledgerAccountId, input.companyId, input.costCenterId],
    );
    return { ok: true };
  }

  async groups(tenantId: string, chartModelId: string) {
    await this.requireChart(tenantId, chartModelId);
    return this.rows(
      `SELECT g.id, g.kind, g.name, g.result_account_id AS "resultAccountId", g.cashflow_name AS "cashflowName",
              g.tax_account_id AS "taxAccountId", g.irrf_rate AS "irrfRate", g.csrf_rate AS "csrfRate",
              g.iss_rate AS "issRate", g.inss_rate AS "inssRate", a.code AS "resultCode"
         FROM finance_groups g
         JOIN ledger_accounts a ON a.id = g.result_account_id
        WHERE g.tenant_id = $1 AND g.chart_model_id = $2
        ORDER BY g.kind, g.name`,
      [tenantId, chartModelId],
    );
  }

  async saveGroup(tenantId: string, actorUserId: string, input: {
    chartModelId: string; kind: string; name: string; resultAccountId: string; cashflowName: string;
    taxAccountId?: string | null; irrfRate?: number; csrfRate?: number; issRate?: number; inssRate?: number;
  }) {
    if (input.kind !== 'revenue' && input.kind !== 'expense') throw new DomainValidationError('O grupo é de receita ou de despesa.');
    if (!input.name.trim() || !input.cashflowName.trim()) throw new DomainValidationError('Informe o grupo e a conta de fluxo.');
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO finance_groups (
         id, tenant_id, chart_model_id, kind, name, result_account_id, cashflow_name, tax_account_id,
         irrf_rate, csrf_rate, iss_rate, inss_rate, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id, tenantId, input.chartModelId, input.kind, input.name.trim(), input.resultAccountId, input.cashflowName.trim(), input.taxAccountId || null, input.irrfRate ?? 0, input.csrfRate ?? 0, input.issRate ?? 0, input.inssRate ?? 0, actorUserId],
    );
    return { id };
  }

  async expenseTypes(tenantId: string) {
    return this.rows(`SELECT id, name, value_kind AS "valueKind", status FROM expense_types WHERE tenant_id = $1 ORDER BY name`, [tenantId]);
  }

  async saveExpenseType(tenantId: string, actorUserId: string, input: { name: string; valueKind: string }) {
    if (input.valueKind !== 'fixed' && input.valueKind !== 'variable') throw new DomainValidationError('O valor é fixo ou variável.');
    if (!input.name.trim()) throw new DomainValidationError('Informe o tipo de despesa.');
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO expense_types (id, tenant_id, name, value_kind, created_by) VALUES ($1,$2,$3,$4,$5)`,
      [id, tenantId, input.name.trim(), input.valueKind, actorUserId],
    );
    return { id };
  }

  async banks(tenantId: string, companyId: string) {
    return this.rows(
      `SELECT id, name, bank_name AS "bankName", agency, account_number AS "accountNumber",
              ledger_account_id AS "ledgerAccountId", status
         FROM bank_accounts WHERE tenant_id = $1 AND company_id = $2 ORDER BY name`,
      [tenantId, companyId],
    );
  }

  async saveBank(tenantId: string, actorUserId: string, input: {
    companyId: string; name: string; bankName?: string; agency?: string; accountNumber?: string; ledgerAccountId?: string | null;
  }) {
    if (!input.name.trim()) throw new DomainValidationError('Informe o nome da conta corrente.');
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO bank_accounts (id, tenant_id, company_id, name, bank_name, agency, account_number, ledger_account_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, tenantId, input.companyId, input.name.trim(), input.bankName?.trim() ?? '', input.agency?.trim() ?? '', input.accountNumber?.trim() ?? '', input.ledgerAccountId || null, actorUserId],
    );
    return { id };
  }

  async partner(tenantId: string, companyId: string, partyType: Party, partyId: string) {
    const chartId = await this.companyChart(tenantId, companyId);
    if (!chartId) return { chartModelId: null, account: null, groups: [] };
    const accounts = await this.rows(
      `SELECT ledger_account_id AS "ledgerAccountId", finance_group_id AS "financeGroupId",
              tax_account_id AS "taxAccountId", irrf_rate AS "irrfRate", csrf_rate AS "csrfRate",
              iss_rate AS "issRate", inss_rate AS "inssRate"
         FROM partner_accounts
        WHERE tenant_id = $1 AND chart_model_id = $2 AND party_type = $3 AND party_id = $4`,
      [tenantId, chartId, partyType, partyId],
    );
    const groups = await this.groups(tenantId, chartId);
    const ledger = await this.accounts(tenantId, chartId);
    return { chartModelId: chartId, account: accounts[0] ?? null, groups, ledger };
  }

  async savePartner(tenantId: string, actorUserId: string, input: {
    companyId: string; partyType: Party; partyId: string; ledgerAccountId: string; financeGroupId: string;
    taxAccountId?: string | null; irrfRate?: number | null; csrfRate?: number | null; issRate?: number | null; inssRate?: number | null;
  }) {
    const chartId = await this.companyChart(tenantId, input.companyId);
    if (!chartId) throw new DomainValidationError('Esta empresa ainda não tem modelo de plano.');
    await this.dataSource.query(
      `INSERT INTO partner_accounts (
         id, tenant_id, chart_model_id, party_type, party_id, ledger_account_id, finance_group_id,
         tax_account_id, irrf_rate, csrf_rate, iss_rate, inss_rate, updated_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (chart_model_id, party_type, party_id) DO UPDATE SET
         ledger_account_id = EXCLUDED.ledger_account_id,
         finance_group_id = EXCLUDED.finance_group_id,
         tax_account_id = EXCLUDED.tax_account_id,
         irrf_rate = EXCLUDED.irrf_rate,
         csrf_rate = EXCLUDED.csrf_rate,
         iss_rate = EXCLUDED.iss_rate,
         inss_rate = EXCLUDED.inss_rate,
         updated_at = now(),
         updated_by = EXCLUDED.updated_by`,
      [randomUUID(), tenantId, chartId, input.partyType, input.partyId, input.ledgerAccountId, input.financeGroupId, input.taxAccountId || null, input.irrfRate ?? null, input.csrfRate ?? null, input.issRate ?? null, input.inssRate ?? null, actorUserId],
    );
    return this.partner(tenantId, input.companyId, input.partyType, input.partyId);
  }

  async receivables(tenantId: string, branchId: string) {
    if ((await this.settings(tenantId)).enabled) {
      await this.ensureReceivables(tenantId);
      await this.postPending(tenantId);
    }
    return this.titles(tenantId, branchId, 'receivable');
  }

  async payables(tenantId: string, branchId: string) {
    if ((await this.settings(tenantId)).enabled) {
      await this.extendContracts(tenantId);
      await this.postPending(tenantId);
    }
    return this.titles(tenantId, branchId, 'payable');
  }

  async saveManualPayable(tenantId: string, actorUserId: string, input: {
    branchId: string; supplierId: string; amount: number; dueDate: string; memo: string;
  }) {
    await this.assertEnabled(tenantId);
    if (!(input.amount > 0)) throw new DomainValidationError('Informe o valor do título.');
    const companyId = await this.branchCompany(tenantId, input.branchId);
    const titleNo = await this.nextNumber(tenantId, 'AV-', 'finance_titles', 'title_no');
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO finance_titles (
         id, tenant_id, company_id, branch_id, direction, title_no, source_type, source_id, party_type, party_id,
         issue_date, due_date, amount, retention_amount, balance, memo, status, created_by
       ) VALUES ($1,$2,$3,$4,'payable',$5,'manual',$1,'supplier',$6,current_date,$7,$8,0,$8,$9,'open',$10)`,
      [id, tenantId, companyId, input.branchId, titleNo, input.supplierId, input.dueDate, money(input.amount), input.memo.trim() || 'Despesa avulsa', actorUserId],
    );
    await this.postTitle(tenantId, id);
    return { id, titleNo };
  }

  async completeTitle(tenantId: string, actorUserId: string, titleId: string, amount: number) {
    await this.assertEnabled(tenantId);
    if (!(amount > 0)) throw new DomainValidationError('Informe o valor da conta do mês.');
    const rows = await this.dataSource.query(
      `UPDATE finance_titles SET amount = $3, balance = $3, status = 'open', updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND status = 'to_complete' RETURNING id`,
      [tenantId, titleId, money(amount)],
    );
    if (!rows[0]) throw new DomainValidationError('Este título não está aguardando o valor.');
    await this.postTitle(tenantId, titleId, actorUserId);
    return { id: titleId, amount: money(amount) };
  }

  async settle(tenantId: string, actorUserId: string, titleId: string, bankAccountId: string, amount: number) {
    await this.assertEnabled(tenantId);
    if (!(amount > 0)) throw new DomainValidationError('Informe o valor da liquidação.');
    const titles = await this.rows<{ createdBy: string; balance: string; status: string; companyId: string }>(
      `SELECT created_by AS "createdBy", balance, status, company_id AS "companyId"
         FROM finance_titles WHERE tenant_id = $1 AND id = $2`,
      [tenantId, titleId],
    );
    const title = titles[0];
    if (!title) throw new DomainValidationError('Título não encontrado.');
    if (title.status === 'settled' || title.status === 'cancelled' || title.status === 'to_complete') {
      throw new DomainValidationError('Este título não pode ser liquidado.');
    }
    await this.assertSegregation(tenantId, actorUserId, title.createdBy, 'Quem lançou o título não liquida.');
    const banks = await this.rows<{ id: string }>(
      `SELECT id FROM bank_accounts WHERE tenant_id = $1 AND id = $2 AND company_id = $3 AND status = 'active'`,
      [tenantId, bankAccountId, title.companyId],
    );
    if (!banks[0]) throw new DomainValidationError('Informe uma conta corrente da empresa.');
    if (amount > Number(title.balance) + 0.001) throw new DomainValidationError('O valor passa do saldo do título.');
    const settlementId = randomUUID();
    const balance = Math.round((Number(title.balance) - amount) * 100) / 100;
    await this.dataSource.query(
      `INSERT INTO finance_settlements (id, tenant_id, title_id, bank_account_id, amount, settled_by)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [settlementId, tenantId, titleId, bankAccountId, money(amount), actorUserId],
    );
    await this.dataSource.query(
      `UPDATE finance_titles SET balance = $3, status = $4, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, titleId, money(balance), balance <= 0 ? 'settled' : 'partial'],
    );
    await this.postSettlement(tenantId, settlementId, actorUserId);
    return { id: settlementId, balance: money(balance) };
  }

  async reconcile(tenantId: string, actorUserId: string, settlementId: string) {
    await this.assertEnabled(tenantId);
    const rows = await this.rows<{ settledBy: string; reconciledAt: string | null }>(
      `SELECT settled_by AS "settledBy", reconciled_at AS "reconciledAt"
         FROM finance_settlements WHERE tenant_id = $1 AND id = $2`,
      [tenantId, settlementId],
    );
    const row = rows[0];
    if (!row) throw new DomainValidationError('Liquidação não encontrada.');
    if (row.reconciledAt) return { id: settlementId, reconciled: true };
    await this.assertSegregation(tenantId, actorUserId, row.settledBy, 'Quem liquidou não concilia esta conta.');
    await this.dataSource.query(
      `UPDATE finance_settlements SET reconciled_at = now(), reconciled_by = $3 WHERE tenant_id = $1 AND id = $2`,
      [tenantId, settlementId, actorUserId],
    );
    return { id: settlementId, reconciled: true };
  }

  async recordStatementEntry(tenantId: string, input: {
    actorUserId: string; ruleOwnerId: string; branchId: string; bankAccountId: string;
    direction: 'in' | 'out'; cents: number; postedOn: string; memo: string;
    ledgerAccountId: string | null; financeGroupId: string | null; auto: boolean;
  }) {
    await this.assertEnabled(tenantId);
    await this.assertSegregation(tenantId, input.actorUserId, input.ruleOwnerId, 'Quem definiu a regra automática não importa o extrato.');
    const companyId = await this.branchCompany(tenantId, input.branchId);
    const banks = await this.rows<{ ledgerAccountId: string | null }>(
      `SELECT ledger_account_id AS "ledgerAccountId"
         FROM bank_accounts WHERE tenant_id = $1 AND id = $2 AND company_id = $3 AND status = 'active'`,
      [tenantId, input.bankAccountId, companyId],
    );
    const bank = banks[0];
    if (!bank) throw new DomainValidationError('Informe uma conta corrente da empresa.');
    if (input.ledgerAccountId) {
      const accounts = await this.rows(`SELECT id FROM ledger_accounts WHERE tenant_id = $1 AND id = $2`, [tenantId, input.ledgerAccountId]);
      if (!accounts[0]) throw new DomainValidationError('A conta contábil da regra não existe.');
    }
    const amount = input.cents / 100;
    const titleId = randomUUID();
    const titleNo = await this.nextNumber(tenantId, 'EX-', 'finance_titles', 'title_no');
    await this.dataSource.query(
      `INSERT INTO finance_titles (
         id, tenant_id, company_id, branch_id, direction, title_no, source_type, source_id, party_type, party_id,
         issue_date, due_date, amount, retention_amount, balance, memo, status, finance_group_id, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,'statement',$1,$7,NULL,$8,$8,$9,0,$9,$10,'open',$11,$12)`,
      [
        titleId, tenantId, companyId, input.branchId,
        input.direction === 'in' ? 'receivable' : 'payable', titleNo,
        input.direction === 'in' ? 'customer' : 'supplier', input.postedOn, money(amount),
        input.memo, input.financeGroupId, input.ruleOwnerId,
      ],
    );
    const settlement = await this.settle(tenantId, input.actorUserId, titleId, input.bankAccountId, amount);
    if (input.ledgerAccountId && bank.ledgerAccountId) {
      const entryId = randomUUID();
      const inserted = await this.dataSource.query(
        `INSERT INTO journal_entries (id, tenant_id, company_id, source_type, source_id, entry_date, memo, created_by)
         VALUES ($1,$2,$3,'statement',$4,$5,$6,$7)
         ON CONFLICT (tenant_id, source_type, source_id) DO NOTHING RETURNING id`,
        [entryId, tenantId, companyId, settlement.id, input.postedOn, input.memo, input.ruleOwnerId],
      );
      if (inserted[0]) {
        if (input.direction === 'in') {
          await this.line(tenantId, entryId, bank.ledgerAccountId, null, amount, 0);
          await this.line(tenantId, entryId, input.ledgerAccountId, null, 0, amount);
        } else {
          await this.line(tenantId, entryId, input.ledgerAccountId, null, amount, 0);
          await this.line(tenantId, entryId, bank.ledgerAccountId, null, 0, amount);
        }
        await this.dataSource.query(
          `UPDATE finance_titles SET journal_status = 'posted', updated_at = now() WHERE tenant_id = $1 AND id = $2`,
          [tenantId, titleId],
        );
      }
    }
    let reconciled = false;
    if (input.auto) {
      try {
        await this.reconcile(tenantId, input.ruleOwnerId, settlement.id);
        reconciled = true;
      } catch {
        reconciled = false;
      }
    }
    return { titleId, titleNo, settlementId: settlement.id, reconciled };
  }

  async treasury(tenantId: string, branchId: string) {
    const expected = await this.rows(
      `SELECT title_no AS "titleNo", direction, due_date AS "dueDate", balance, g.cashflow_name AS "cashflowName"
         FROM finance_titles t
         LEFT JOIN finance_groups g ON g.id = t.finance_group_id
        WHERE t.tenant_id = $1 AND t.branch_id = $2 AND t.status IN ('open', 'partial', 'to_complete')
        ORDER BY t.due_date, t.title_no`,
      [tenantId, branchId],
    );
    const actual = await this.rows(
      `SELECT t.title_no AS "titleNo", t.direction, s.amount, s.settled_at AS "settledAt",
              s.id AS "settlementId", s.reconciled_at AS "reconciledAt", b.name AS "bankName",
              g.cashflow_name AS "cashflowName"
         FROM finance_settlements s
         JOIN finance_titles t ON t.id = s.title_id
         LEFT JOIN bank_accounts b ON b.id = s.bank_account_id
         LEFT JOIN finance_groups g ON g.id = t.finance_group_id
        WHERE s.tenant_id = $1 AND t.branch_id = $2
        ORDER BY s.settled_at DESC`,
      [tenantId, branchId],
    );
    return { expected, actual };
  }

  async contracts(tenantId: string, branchId: string) {
    if ((await this.settings(tenantId)).enabled) await this.extendContracts(tenantId);
    return this.rows(
      `SELECT c.id, c.contract_no AS "contractNo", c.amount, c.starts_on AS "startsOn", c.ends_on AS "endsOn",
              c.index_kind AS "indexKind", c.index_percent AS "indexPercent", c.renewal, c.next_adjustment_on AS "nextAdjustmentOn",
              c.status, s.name AS "supplierName", e.name AS "expenseName", e.value_kind AS "valueKind",
              (c.renewal = 'notice' AND c.next_adjustment_on IS NOT NULL AND c.next_adjustment_on <= current_date) AS "renewalDue"
         FROM purchase_contracts c
         JOIN stock_suppliers s ON s.id = c.supplier_id
         JOIN expense_types e ON e.id = c.expense_type_id
        WHERE c.tenant_id = $1 AND c.branch_id = $2
        ORDER BY c.created_at DESC`,
      [tenantId, branchId],
    );
  }

  async saveContract(tenantId: string, actorUserId: string, input: {
    branchId: string; supplierId: string; expenseTypeId: string; amount?: number | null;
    startsOn: string; endsOn?: string | null; indexKind: string; indexPercent: number; renewal: string;
  }) {
    await this.assertEnabled(tenantId);
    const types = await this.rows<{ valueKind: string }>(
      `SELECT value_kind AS "valueKind" FROM expense_types WHERE tenant_id = $1 AND id = $2`,
      [tenantId, input.expenseTypeId],
    );
    const valueKind = types[0]?.valueKind;
    if (!valueKind) throw new DomainValidationError('Informe o tipo de despesa.');
    if (!['ipca', 'igpm', 'inpc', 'percent'].includes(input.indexKind)) throw new DomainValidationError('Informe o índice de reajuste.');
    if (input.renewal !== 'notice' && input.renewal !== 'automatic') throw new DomainValidationError('A renovação é por aviso ou automática.');
    if (valueKind === 'fixed' && !(Number(input.amount) > 0)) throw new DomainValidationError('Informe o valor fixo do contrato.');
    const companyId = await this.branchCompany(tenantId, input.branchId);
    const contractNo = await this.nextNumber(tenantId, 'CT-', 'purchase_contracts', 'contract_no');
    const id = randomUUID();
    const startsOn = input.startsOn.slice(0, 10);
    const endsOn = input.endsOn?.slice(0, 10) || null;
    await this.dataSource.query(
      `INSERT INTO purchase_contracts (
         id, tenant_id, company_id, branch_id, supplier_id, expense_type_id, contract_no, amount,
         starts_on, ends_on, index_kind, index_percent, renewal, next_adjustment_on, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [id, tenantId, companyId, input.branchId, input.supplierId, input.expenseTypeId, contractNo, valueKind === 'fixed' ? money(Number(input.amount)) : null, startsOn, endsOn, input.indexKind, input.indexPercent ?? 0, input.renewal, addMonths(startsOn, 12), actorUserId],
    );
    await this.generateInstallments(tenantId, actorUserId, id);
    return { id, contractNo };
  }

  async obligations(tenantId: string, companyId: string) {
    const company = await this.rows<{ legalName: string; chartModelId: string | null; regime: string | null }>(
      `SELECT c.legal_name AS "legalName", c.chart_model_id AS "chartModelId", s.tax_regime AS regime
         FROM companies c
         LEFT JOIN fiscal_settings s ON s.company_id = c.id
        WHERE c.tenant_id = $1 AND c.id = $2
        LIMIT 1`,
      [tenantId, companyId],
    );
    const row = company[0];
    if (!row) throw new DomainValidationError('Empresa não encontrada.');
    const issued = await this.rows<{ count: string }>(
      `SELECT count(*)::text AS count FROM fiscal_documents
        WHERE tenant_id = $1 AND company_id = $2 AND status = 'issued'`,
      [tenantId, companyId],
    );
    const inbound = await this.rows<{ count: string }>(
      `SELECT count(*)::text AS count FROM finance_titles
        WHERE tenant_id = $1 AND company_id = $2 AND direction = 'payable' AND fiscal_document_no IS NOT NULL`,
      [tenantId, companyId],
    );
    const mapped = row.chartModelId
      ? await this.rows<{ count: string }>(
        `SELECT count(*)::text AS count FROM ledger_accounts
          WHERE tenant_id = $1 AND chart_model_id = $2 AND referential_code IS NOT NULL AND referential_code <> ''`,
        [tenantId, row.chartModelId],
      )
      : [{ count: '0' }];
    const journals = await this.rows<{ count: string }>(
      `SELECT count(*)::text AS count FROM journal_entries WHERE tenant_id = $1 AND company_id = $2`,
      [tenantId, companyId],
    );
    return {
      legalName: row.legalName,
      regime: row.regime || '',
      chartReady: Boolean(row.chartModelId),
      issuedNotes: Number(issued[0]?.count ?? 0),
      inboundNotes: Number(inbound[0]?.count ?? 0),
      referentialAccounts: Number(mapped[0]?.count ?? 0),
      journalEntries: Number(journals[0]?.count ?? 0),
    };
  }

  async ensureReceivableForOrder(tenantId: string, serviceOrderId: string) {
    if (!(await this.settings(tenantId)).enabled) return;
    await this.ensureReceivables(tenantId, serviceOrderId);
  }

  async stampServiceOrders(tenantId: string, serviceOrderIds: string[], documentNo: string) {
    if (serviceOrderIds.length === 0 || !documentNo) return;
    await this.dataSource.query(
      `UPDATE finance_titles SET fiscal_document_no = $3, updated_at = now()
        WHERE tenant_id = $1 AND source_type = 'os' AND source_id = ANY($2::uuid[]) AND fiscal_document_no IS NULL`,
      [tenantId, serviceOrderIds, documentNo],
    );
  }

  async applyReceipt(tenantId: string, serviceOrderId: string, amount: number, actorUserId: string, paymentId: string | null) {
    if (!(amount > 0) || !(await this.settings(tenantId)).enabled) return;
    await this.ensureReceivables(tenantId, serviceOrderId);
    const titles = await this.rows<{ id: string; balance: string; companyId: string }>(
      `SELECT id, balance, company_id AS "companyId" FROM finance_titles
        WHERE tenant_id = $1 AND source_type = 'os' AND source_id = $2 AND status IN ('open', 'partial')
        LIMIT 1`,
      [tenantId, serviceOrderId],
    );
    const title = titles[0];
    if (!title) return;
    const banks = await this.rows<{ id: string }>(
      `SELECT id FROM bank_accounts WHERE tenant_id = $1 AND company_id = $2 AND status = 'active' ORDER BY created_at LIMIT 1`,
      [tenantId, title.companyId],
    );
    const applied = Math.min(amount, Number(title.balance));
    if (!(applied > 0)) return;
    const settlementId = randomUUID();
    const balance = Math.round((Number(title.balance) - applied) * 100) / 100;
    await this.dataSource.query(
      `INSERT INTO finance_settlements (id, tenant_id, title_id, bank_account_id, payment_id, amount, settled_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [settlementId, tenantId, title.id, banks[0]?.id ?? null, paymentId, money(applied), actorUserId],
    );
    await this.dataSource.query(
      `UPDATE finance_titles SET balance = $3, status = $4, updated_at = now() WHERE id = $1 AND tenant_id = $2`,
      [title.id, tenantId, money(balance), balance <= 0 ? 'settled' : 'partial'],
    );
    await this.postSettlement(tenantId, settlementId, actorUserId);
  }

  async assertSegregation(tenantId: string, actorUserId: string, otherUserId: string | null, message: string) {
    if (!otherUserId || otherUserId === actorUserId) {
      if (!otherUserId) return;
      const settings = await this.settings(tenantId);
      if (settings.waived || await this.isMaster(tenantId, actorUserId)) return;
      throw new DomainValidationError(message);
    }
  }

  async provisionPurchase(tenantId: string, actorUserId: string, purchaseId: string) {
    if (!(await this.settings(tenantId)).enabled) return;
    const rows = await this.rows<{
      orderNo: string; branchId: string; supplierId: string; companyId: string; amount: string; missing: string;
    }>(
      `SELECT o.order_no AS "orderNo", o.branch_id AS "branchId", o.supplier_id AS "supplierId", b.company_id AS "companyId",
              COALESCE(SUM(l.quantity * COALESCE(l.unit_price, 0)), 0)::text AS amount,
              count(*) FILTER (WHERE l.unit_price IS NULL)::text AS missing
         FROM purchase_orders o
         JOIN branches b ON b.id = o.branch_id
         JOIN purchase_order_lines l ON l.purchase_order_id = o.id
        WHERE o.tenant_id = $1 AND o.id = $2
        GROUP BY o.order_no, o.branch_id, o.supplier_id, b.company_id`,
      [tenantId, purchaseId],
    );
    const order = rows[0];
    if (!order) throw new DomainValidationError('Pedido não encontrado.');
    if (Number(order.missing) > 0) throw new DomainValidationError('A cotação ainda não preencheu o preço de todas as linhas.');
    if (!(Number(order.amount) > 0)) throw new DomainValidationError('O pedido aprovado precisa de valor.');
    const existing = await this.rows<{ id: string }>(
      `SELECT id FROM finance_titles WHERE tenant_id = $1 AND source_type = 'purchase' AND source_id = $2`,
      [tenantId, purchaseId],
    );
    if (existing[0]) return;
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO finance_titles (
         id, tenant_id, company_id, branch_id, direction, title_no, source_type, source_id, party_type, party_id,
         issue_date, due_date, amount, retention_amount, balance, memo, status, created_by
       ) VALUES ($1,$2,$3,$4,'payable',$5,'purchase',$6,'supplier',$7,current_date,current_date + 7,$8,0,$8,$9,'open',$10)`,
      [id, tenantId, order.companyId, order.branchId, order.orderNo, purchaseId, order.supplierId, money(Number(order.amount)), `Pedido ${order.orderNo}`, actorUserId],
    );
    await this.postTitle(tenantId, id, actorUserId);
  }

  async stampPurchase(tenantId: string, purchaseId: string, documentNo: string) {
    await this.dataSource.query(
      `UPDATE purchase_orders SET fiscal_document_no = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, purchaseId, documentNo],
    );
    await this.dataSource.query(
      `UPDATE finance_titles SET fiscal_document_no = $3, updated_at = now()
        WHERE tenant_id = $1 AND source_type = 'purchase' AND source_id = $2`,
      [tenantId, purchaseId, documentNo],
    );
  }

  async publicQuote(token: string) {
    const orders = await this.rows<{
      id: string; orderNo: string; status: string; supplierName: string; branchName: string;
    }>(
      `SELECT o.id, o.order_no AS "orderNo", o.status, s.name AS "supplierName", b.display_name AS "branchName"
         FROM purchase_orders o
         JOIN stock_suppliers s ON s.id = o.supplier_id
         JOIN branches b ON b.id = o.branch_id
        WHERE o.public_token = $1`,
      [token],
    );
    const order = orders[0];
    if (!order) throw new DomainValidationError('Cotação não encontrada.');
    const lines = await this.rows(
      `SELECT l.material_id AS "materialId", m.name, m.unit, l.quantity, l.unit_price AS "unitPrice"
         FROM purchase_order_lines l
         JOIN stock_materials m ON m.id = l.material_id
        WHERE l.purchase_order_id = $1
        ORDER BY m.name`,
      [order.id],
    );
    return { ...order, lines, editable: order.status === 'sent' || order.status === 'answered' };
  }

  async answerQuote(token: string, lines: Array<{ materialId: string; unitPrice: number }>) {
    const quote = await this.publicQuote(token);
    if (!quote.editable) throw new DomainValidationError('Esta cotação não aceita mais preço.');
    for (const line of lines) {
      if (!(line.unitPrice >= 0)) throw new DomainValidationError('Informe o preço de cada item.');
      await this.dataSource.query(
        `UPDATE purchase_order_lines SET unit_price = $3
          WHERE purchase_order_id = $1 AND material_id = $2`,
        [quote.id, line.materialId, line.unitPrice],
      );
    }
    await this.dataSource.query(
      `UPDATE purchase_orders SET status = 'answered', updated_at = now()
        WHERE id = $1 AND status IN ('sent', 'answered')`,
      [quote.id],
    );
    return this.publicQuote(token);
  }

  private async postPending(tenantId: string) {
    const pending = await this.rows<{ id: string }>(
      `SELECT id FROM finance_titles
        WHERE tenant_id = $1 AND journal_status = 'pending' AND status <> 'to_complete'
        ORDER BY issue_date LIMIT 100`,
      [tenantId],
    );
    for (const title of pending) await this.postTitle(tenantId, title.id);
  }

  private async titles(tenantId: string, branchId: string, direction: 'receivable' | 'payable') {
    const party = direction === 'receivable' ? 'customers' : 'stock_suppliers';
    const nameColumn = direction === 'receivable' ? 'legal_name' : 'name';
    return this.rows(
      `SELECT t.id, t.title_no AS "titleNo", t.source_type AS "sourceType", t.issue_date AS "issueDate",
              t.due_date AS "dueDate", t.amount, t.retention_amount AS "retentionAmount", t.balance,
              t.fiscal_document_no AS "fiscalDocumentNo", t.status, t.memo, t.journal_status AS "journalStatus",
              p.${nameColumn} AS "partyName", g.name AS "groupName"
         FROM finance_titles t
         LEFT JOIN ${party} p ON p.id = t.party_id
         LEFT JOIN finance_groups g ON g.id = t.finance_group_id
        WHERE t.tenant_id = $1 AND t.branch_id = $2 AND t.direction = $3
        ORDER BY t.due_date, t.title_no`,
      [tenantId, branchId, direction],
    );
  }

  private async ensureReceivables(tenantId: string, serviceOrderId?: string) {
    await this.dataSource.query(
      `INSERT INTO finance_titles (
         id, tenant_id, company_id, branch_id, direction, title_no, source_type, source_id, party_type, party_id,
         issue_date, due_date, amount, retention_amount, balance, memo, status, created_by
       )
       SELECT gen_random_uuid(), o.tenant_id, b.company_id, o.branch_id, 'receivable', o.order_no, 'os', o.id,
              'customer', o.customer_id, o.opened_at::date,
              (o.promised_delivery_date + make_interval(days => COALESCE(o.payment_terms_days, 0)))::date,
              COALESCE(o.total_value, 0), 0, COALESCE(o.total_value, 0), 'Ordem de serviço', 'open', o.created_by
         FROM service_orders o
         JOIN branches b ON b.id = o.branch_id
        WHERE o.tenant_id = $1 AND o.is_deleted = false
          AND ($2::uuid IS NULL OR o.id = $2::uuid)
          AND NOT EXISTS (
            SELECT 1 FROM finance_titles t
             WHERE t.tenant_id = o.tenant_id AND t.source_type = 'os' AND t.source_id = o.id
          )
       ON CONFLICT (tenant_id, title_no) DO NOTHING`,
      [tenantId, serviceOrderId ?? null],
    );
    await this.dataSource.query(
      `UPDATE finance_titles t
          SET amount = COALESCE(o.total_value, 0),
              balance = GREATEST(COALESCE(o.total_value, 0) - t.retention_amount, 0),
              updated_at = now()
         FROM service_orders o
        WHERE t.tenant_id = $1 AND t.source_type = 'os' AND t.source_id = o.id
          AND t.status = 'open'
          AND NOT EXISTS (SELECT 1 FROM finance_settlements s WHERE s.title_id = t.id)
          AND ($2::uuid IS NULL OR o.id = $2::uuid)`,
      [tenantId, serviceOrderId ?? null],
    );
    await this.dataSource.query(
      `UPDATE finance_titles t
          SET fiscal_document_no = d.document_no, updated_at = now()
         FROM fiscal_documents d
        WHERE t.tenant_id = $1 AND t.source_type = 'os' AND t.fiscal_document_no IS NULL
          AND d.tenant_id = t.tenant_id AND d.status = 'issued'
          AND (d.service_order_id = t.source_id OR EXISTS (
            SELECT 1 FROM fiscal_document_orders link
             WHERE link.document_id = d.id AND link.service_order_id = t.source_id
          ))`,
      [tenantId],
    );
  }

  private async generateInstallments(tenantId: string, actorUserId: string, contractId: string) {
    const contracts = await this.rows<{
      id: string; contractNo: string; companyId: string; branchId: string; supplierId: string; amount: string | null;
      startsOn: string; endsOn: string | null; valueKind: string;
    }>(
      `SELECT c.id, c.contract_no AS "contractNo", c.company_id AS "companyId", c.branch_id AS "branchId",
              c.supplier_id AS "supplierId", c.amount, c.starts_on AS "startsOn", c.ends_on AS "endsOn",
              e.value_kind AS "valueKind"
         FROM purchase_contracts c
         JOIN expense_types e ON e.id = c.expense_type_id
        WHERE c.tenant_id = $1 AND c.id = $2 AND c.status = 'active'`,
      [tenantId, contractId],
    );
    const contract = contracts[0];
    if (!contract) return;
    const today = new Date().toISOString().slice(0, 10);
    const dates = installmentDates(String(contract.startsOn).slice(0, 10), contract.endsOn ? String(contract.endsOn).slice(0, 10) : null, today);
    for (const [index, due] of dates.entries()) {
      const titleNo = `${contract.contractNo}/${String(index + 1).padStart(2, '0')}`;
      const variable = contract.valueKind === 'variable';
      const amount = variable ? 0 : Number(contract.amount ?? 0);
      await this.dataSource.query(
        `INSERT INTO finance_titles (
           id, tenant_id, company_id, branch_id, direction, title_no, source_type, source_id, party_type, party_id,
           issue_date, due_date, amount, retention_amount, balance, memo, status, created_by
         ) VALUES ($1,$2,$3,$4,'payable',$5,'contract',$6,'supplier',$7,$8,$8,$9,0,$9,$10,$11,$12)
         ON CONFLICT (tenant_id, title_no) DO NOTHING`,
        [randomUUID(), tenantId, contract.companyId, contract.branchId, titleNo, contract.id, contract.supplierId, due, money(amount), contract.contractNo, variable ? 'to_complete' : 'open', actorUserId],
      );
    }
  }

  private async extendContracts(tenantId: string) {
    await this.applyAdjustments(tenantId);
    const contracts = await this.rows<{ id: string; createdBy: string }>(
      `SELECT id, created_by AS "createdBy" FROM purchase_contracts WHERE tenant_id = $1 AND status = 'active'`,
      [tenantId],
    );
    for (const contract of contracts) {
      await this.generateInstallments(tenantId, contract.createdBy, contract.id);
    }
  }

  private async applyAdjustments(tenantId: string) {
    const due = await this.rows<{ id: string; indexPercent: string; nextAdjustmentOn: string }>(
      `SELECT id, index_percent AS "indexPercent", next_adjustment_on AS "nextAdjustmentOn"
         FROM purchase_contracts
        WHERE tenant_id = $1 AND status = 'active' AND renewal = 'automatic'
          AND next_adjustment_on IS NOT NULL AND next_adjustment_on <= current_date AND index_percent > 0`,
      [tenantId],
    );
    for (const contract of due) {
      const factor = 1 + Number(contract.indexPercent) / 100;
      await this.dataSource.query(
        `UPDATE finance_titles
            SET amount = round(amount * $3, 2), balance = round(balance * $3, 2), updated_at = now()
          WHERE tenant_id = $1 AND source_type = 'contract' AND source_id = $2
            AND status = 'open' AND due_date >= current_date`,
        [tenantId, contract.id, factor],
      );
      await this.dataSource.query(
        `UPDATE purchase_contracts
            SET amount = CASE WHEN amount IS NULL THEN NULL ELSE round(amount * $3, 2) END,
                next_adjustment_on = ($4::date + interval '1 year')::date, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [tenantId, contract.id, factor, String(contract.nextAdjustmentOn).slice(0, 10)],
      );
    }
  }

  private async postTitle(tenantId: string, titleId: string, actorUserId?: string) {
    const titles = await this.rows<{
      id: string; companyId: string; direction: string; partyType: Party; partyId: string; amount: string;
      issueDate: string; titleNo: string; createdBy: string; status: string; financeGroupId: string | null;
    }>(
      `SELECT id, company_id AS "companyId", direction, party_type AS "partyType", party_id AS "partyId",
              amount, issue_date AS "issueDate", title_no AS "titleNo", created_by AS "createdBy", status,
              finance_group_id AS "financeGroupId"
         FROM finance_titles WHERE tenant_id = $1 AND id = $2`,
      [tenantId, titleId],
    );
    const title = titles[0];
    if (!title || title.status === 'to_complete') return;
    if (!(Number(title.amount) > 0)) {
      await this.dataSource.query(`UPDATE finance_titles SET journal_status = 'posted' WHERE id = $1 AND tenant_id = $2`, [title.id, tenantId]);
      return;
    }
    const posting = await this.postingAccounts(tenantId, title.companyId, title.partyType, title.partyId);
    if (!posting) return;
    const gross = Number(title.amount);
    const rates = posting.rates;
    const retention = title.direction === 'payable' ? retentionAmount(gross, rates) : 0;
    if (retention > 0 && !posting.taxAccountId) return;
    const costCenterId = await this.costCenterFor(tenantId, title.companyId, posting.resultAccountId);
    if (costCenterId === 'blocked') return;
    const actor = actorUserId || title.createdBy;
    const entryId = randomUUID();
    const inserted = await this.dataSource.query(
      `INSERT INTO journal_entries (id, tenant_id, company_id, source_type, source_id, entry_date, memo, created_by)
       VALUES ($1,$2,$3,'title',$4,$5,$6,$7)
       ON CONFLICT (tenant_id, source_type, source_id) DO NOTHING
       RETURNING id`,
      [entryId, tenantId, title.companyId, title.id, String(title.issueDate).slice(0, 10), `Título ${title.titleNo}`, actor],
    );
    if (!inserted[0]) {
      await this.dataSource.query(`UPDATE finance_titles SET journal_status = 'posted', finance_group_id = $3 WHERE id = $1 AND tenant_id = $2`, [title.id, tenantId, posting.groupId]);
      return;
    }
    if (title.direction === 'receivable') {
      await this.line(tenantId, entryId, posting.partyAccountId, null, gross, 0);
      await this.line(tenantId, entryId, posting.resultAccountId, costCenterId, 0, gross);
    } else {
      await this.line(tenantId, entryId, posting.resultAccountId, costCenterId, gross, 0);
      await this.line(tenantId, entryId, posting.partyAccountId, null, 0, gross);
      if (retention > 0 && posting.taxAccountId) {
        await this.line(tenantId, entryId, posting.partyAccountId, null, retention, 0);
        await this.line(tenantId, entryId, posting.taxAccountId, null, 0, retention);
      }
    }
    const balance = Math.round((gross - retention) * 100) / 100;
    await this.dataSource.query(
      `UPDATE finance_titles
          SET retention_amount = $3, balance = CASE WHEN status = 'open' THEN $4 ELSE balance END,
              finance_group_id = $5, journal_status = 'posted', updated_at = now()
        WHERE id = $1 AND tenant_id = $2`,
      [title.id, tenantId, money(retention), money(Math.max(balance, 0)), posting.groupId],
    );
  }

  private async postSettlement(tenantId: string, settlementId: string, actorUserId: string) {
    const rows = await this.rows<{
      amount: string; companyId: string; direction: string; partyType: Party; partyId: string; titleNo: string; bankAccountId: string | null; settledAt: string;
    }>(
      `SELECT s.amount, t.company_id AS "companyId", t.direction, t.party_type AS "partyType", t.party_id AS "partyId",
              t.title_no AS "titleNo", s.bank_account_id AS "bankAccountId", s.settled_at AS "settledAt"
         FROM finance_settlements s
         JOIN finance_titles t ON t.id = s.title_id
        WHERE s.tenant_id = $1 AND s.id = $2`,
      [tenantId, settlementId],
    );
    const settlement = rows[0];
    if (!settlement?.bankAccountId) return;
    const banks = await this.rows<{ ledgerAccountId: string | null }>(
      `SELECT ledger_account_id AS "ledgerAccountId" FROM bank_accounts WHERE id = $1`,
      [settlement.bankAccountId],
    );
    const bankAccount = banks[0]?.ledgerAccountId;
    if (!bankAccount) return;
    const posting = await this.postingAccounts(tenantId, settlement.companyId, settlement.partyType, settlement.partyId);
    if (!posting) return;
    const entryId = randomUUID();
    const inserted = await this.dataSource.query(
      `INSERT INTO journal_entries (id, tenant_id, company_id, source_type, source_id, entry_date, memo, created_by)
       VALUES ($1,$2,$3,'settlement',$4,$5,$6,$7)
       ON CONFLICT (tenant_id, source_type, source_id) DO NOTHING RETURNING id`,
      [entryId, tenantId, settlement.companyId, settlementId, String(settlement.settledAt).slice(0, 10), `Liquidação ${settlement.titleNo}`, actorUserId],
    );
    if (!inserted[0]) return;
    const amount = Number(settlement.amount);
    if (settlement.direction === 'receivable') {
      await this.line(tenantId, entryId, bankAccount, null, amount, 0);
      await this.line(tenantId, entryId, posting.partyAccountId, null, 0, amount);
    } else {
      await this.line(tenantId, entryId, posting.partyAccountId, null, amount, 0);
      await this.line(tenantId, entryId, bankAccount, null, 0, amount);
    }
  }

  private async postingAccounts(tenantId: string, companyId: string, partyType: Party, partyId: string) {
    const rows = await this.rows<{
      partyAccountId: string; resultAccountId: string; groupId: string; taxAccountId: string | null;
      irrf: string; csrf: string; iss: string; inss: string; rule: string;
    }>(
      `SELECT pa.ledger_account_id AS "partyAccountId", g.result_account_id AS "resultAccountId", g.id AS "groupId",
              COALESCE(pa.tax_account_id, g.tax_account_id) AS "taxAccountId",
              COALESCE(pa.irrf_rate, g.irrf_rate, 0)::text AS irrf,
              COALESCE(pa.csrf_rate, g.csrf_rate, 0)::text AS csrf,
              COALESCE(pa.iss_rate, g.iss_rate, 0)::text AS iss,
              COALESCE(pa.inss_rate, g.inss_rate, 0)::text AS inss,
              a.cost_center_rule AS rule
         FROM companies c
         JOIN partner_accounts pa ON pa.chart_model_id = c.chart_model_id AND pa.party_type = $3 AND pa.party_id = $4
         JOIN finance_groups g ON g.id = pa.finance_group_id
         JOIN ledger_accounts a ON a.id = g.result_account_id
        WHERE c.tenant_id = $1 AND c.id = $2`,
      [tenantId, companyId, partyType, partyId],
    );
    const row = rows[0];
    if (!row) return null;
    const rates: RetentionRates = { irrf: Number(row.irrf), csrf: Number(row.csrf), iss: Number(row.iss), inss: Number(row.inss) };
    return { ...row, rates };
  }

  private async costCenterFor(tenantId: string, companyId: string, accountId: string): Promise<string | null | 'blocked'> {
    const accounts = await this.rows<{ rule: string }>(
      `SELECT cost_center_rule AS rule FROM ledger_accounts WHERE tenant_id = $1 AND id = $2`,
      [tenantId, accountId],
    );
    const rule = accounts[0]?.rule ?? 'optional';
    if (rule === 'optional') return null;
    const links = await this.rows<{ costCenterId: string }>(
      `SELECT cost_center_id AS "costCenterId" FROM account_cost_centers
        WHERE tenant_id = $1 AND ledger_account_id = $2 AND company_id = $3`,
      [tenantId, accountId, companyId],
    );
    if (links[0]) return links[0].costCenterId;
    if (rule === 'required' || rule === 'specific') return 'blocked';
    return null;
  }

  private async line(tenantId: string, entryId: string, accountId: string, costCenterId: string | null, debit: number, credit: number) {
    await this.dataSource.query(
      `INSERT INTO journal_lines (id, tenant_id, entry_id, ledger_account_id, cost_center_id, debit, credit)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [randomUUID(), tenantId, entryId, accountId, costCenterId, money(debit), money(credit)],
    );
  }

  private async assertEnabled(tenantId: string) {
    if (!(await this.settings(tenantId)).enabled) throw new DomainValidationError('O módulo financeiro está desligado.');
  }

  private async requireChart(tenantId: string, chartModelId: string) {
    const rows = await this.rows(`SELECT id FROM chart_models WHERE tenant_id = $1 AND id = $2`, [tenantId, chartModelId]);
    if (!rows[0]) throw new DomainValidationError('Plano de contas não encontrado.');
  }

  private async companyChart(tenantId: string, companyId: string) {
    const rows = await this.rows<{ chartModelId: string | null }>(
      `SELECT chart_model_id AS "chartModelId" FROM companies WHERE tenant_id = $1 AND id = $2`,
      [tenantId, companyId],
    );
    return rows[0]?.chartModelId ?? null;
  }

  private async branchCompany(tenantId: string, branchId: string) {
    const rows = await this.rows<{ companyId: string }>(
      `SELECT company_id AS "companyId" FROM branches WHERE tenant_id = $1 AND id = $2`,
      [tenantId, branchId],
    );
    if (!rows[0]?.companyId) throw new DomainValidationError('Filial não encontrada.');
    return rows[0].companyId;
  }

  private async isMaster(tenantId: string, userId: string) {
    const rows = await this.rows(
      `SELECT 1 FROM user_role_assignments a
         JOIN roles r ON r.id = a.role_id
        WHERE a.tenant_id = $1 AND a.user_id = $2 AND a.revoked_at IS NULL AND upper(r.code) = 'MASTER_ADMINISTRATOR'
        LIMIT 1`,
      [tenantId, userId],
    );
    return Boolean(rows[0]);
  }

  private async nextNumber(tenantId: string, prefix: string, table: string, column: string) {
    const rows = await this.rows<{ max: string | null }>(
      `SELECT max(substring(${column} from ${prefix.length + 1})::int)::text AS max
         FROM ${table} WHERE tenant_id = $1 AND ${column} ~ $2`,
      [tenantId, `^${prefix}[0-9]+$`],
    );
    const next = (Number(rows[0]?.max ?? 0) || 0) + 1;
    return `${prefix}${String(next).padStart(6, '0')}`;
  }

  private async rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await (this.dataSource as Queryable).query(sql, params)) as T[];
  }
}
