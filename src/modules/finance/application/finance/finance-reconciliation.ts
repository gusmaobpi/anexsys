import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { DomainValidationError } from 'src/shared/errors/domain-validation.error';
import { FinanceLedger } from './finance-ledger';
import { money } from './finance-ledger.rules';
import {
  decideCardMatches,
  decideStatementMatches,
  ITAU_BANK_CODE,
  parseCardStatement,
  parseItauFebraban,
  sameBankAccount,
  STATEMENT_ENTRY_KINDS,
  type HistoryRule,
  type StatementEntryKind,
} from './finance-reconciliation.rules';

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<unknown[]> };

@Injectable()
export class FinanceReconciliation {
  constructor(
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(FinanceLedger) private readonly ledger: FinanceLedger,
  ) {}

  async banks(tenantId: string, branchIds: string[]) {
    return this.rows(
      `SELECT b.id, b.name, b.bank_name AS "bankName", b.agency, b.account_number AS "accountNumber", c.legal_name AS "companyName"
         FROM bank_accounts b
         JOIN companies c ON c.id = b.company_id
        WHERE b.tenant_id = $1 AND b.status = 'active'
          AND b.company_id IN (SELECT company_id FROM branches WHERE tenant_id = $1 AND id = ANY($2::uuid[]))
        ORDER BY c.legal_name, b.name`,
      [tenantId, branchIds],
    );
  }

  async rules(tenantId: string) {
    return this.rows(
      `SELECT id, history_code AS "historyCode", direction, action, entry_kind AS "entryKind", auto,
              tolerance_days AS "toleranceDays", finance_group_id AS "financeGroupId", ledger_account_id AS "ledgerAccountId"
         FROM reconciliation_rules WHERE tenant_id = $1 AND bank_code = $2
        ORDER BY history_code, direction`,
      [tenantId, ITAU_BANK_CODE],
    );
  }

  async saveRule(tenantId: string, actorUserId: string, input: {
    historyCode: string; direction: 'in' | 'out' | 'both'; action: 'match' | 'generate';
    entryKind: string; auto: boolean; toleranceDays: number; financeGroupId?: string; ledgerAccountId?: string;
  }) {
    const historyCode = normalizeHistory(input.historyCode);
    const entryKind = normalizeKind(input.entryKind);
    const toleranceDays = normalizeTolerance(input.toleranceDays);
    if (input.ledgerAccountId) {
      const accounts = await this.rows(`SELECT id FROM ledger_accounts WHERE tenant_id = $1 AND id = $2`, [tenantId, input.ledgerAccountId]);
      if (!accounts[0]) throw new DomainValidationError('A conta contábil da regra não existe.');
    }
    await this.dataSource.query(
      `INSERT INTO reconciliation_rules (
         id, tenant_id, bank_code, history_code, direction, action, entry_kind, auto, tolerance_days,
         finance_group_id, ledger_account_id, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (tenant_id, bank_code, history_code, direction) DO UPDATE
         SET action = EXCLUDED.action, entry_kind = EXCLUDED.entry_kind, auto = EXCLUDED.auto,
             tolerance_days = EXCLUDED.tolerance_days, finance_group_id = EXCLUDED.finance_group_id,
             ledger_account_id = EXCLUDED.ledger_account_id`,
      [
        randomUUID(), tenantId, ITAU_BANK_CODE, historyCode, input.direction, input.action, entryKind,
        input.auto, toleranceDays, input.financeGroupId ?? null, input.ledgerAccountId ?? null, actorUserId,
      ],
    );
    return this.rules(tenantId);
  }

  async bankBoard(tenantId: string, bankAccountId: string) {
    await this.bank(tenantId, bankAccountId);
    const [lines, movements, statement, ledger] = await Promise.all([
      this.rows(
        `SELECT l.id, l.posted_on AS "postedOn", l.direction, l.amount, l.cents, l.history_code AS "historyCode",
                l.history_text AS "history", l.document_no AS "documentNo", l.status, l.note, t.title_no AS "titleNo"
           FROM bank_statement_lines l
           LEFT JOIN finance_settlements s ON s.id = l.settlement_id
           LEFT JOIN finance_titles t ON t.id = s.title_id
          WHERE l.tenant_id = $1 AND l.bank_account_id = $2
          ORDER BY l.posted_on DESC, l.line_no DESC
          LIMIT 300`,
        [tenantId, bankAccountId],
      ),
      this.openMovements(tenantId, bankAccountId),
      this.rows<{ cents: string }>(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN cents ELSE -cents END), 0)::text AS cents
           FROM bank_statement_lines WHERE tenant_id = $1 AND bank_account_id = $2`,
        [tenantId, bankAccountId],
      ),
      this.rows<{ cents: string }>(
        `SELECT COALESCE(SUM(CASE WHEN t.direction = 'receivable' THEN round(s.amount * 100) ELSE -round(s.amount * 100) END), 0)::text AS cents
           FROM finance_settlements s
           JOIN finance_titles t ON t.id = s.title_id
          WHERE s.tenant_id = $1 AND s.bank_account_id = $2`,
        [tenantId, bankAccountId],
      ),
    ]);
    const statementCents = Number(statement[0]?.cents ?? 0);
    const ledgerCents = Number(ledger[0]?.cents ?? 0);
    return { lines, movements, statementCents, ledgerCents, differenceCents: statementCents - ledgerCents };
  }

  async importBank(tenantId: string, actorUserId: string, input: { bankAccountId: string; branchId: string; content: string; fileName?: string }) {
    const account = await this.bank(tenantId, input.bankAccountId);
    const companyId = await this.branchCompany(tenantId, input.branchId);
    if (companyId !== account.companyId) throw new DomainValidationError('A filial escolhida não pertence à empresa da conta.');
    const parsed = parseItauFebraban(input.content);
    if (!sameBankAccount(parsed[0].agency, parsed[0].account, account.agency, account.accountNumber, parsed[0].agencyDigit, parsed[0].accountDigit)) {
      throw new DomainValidationError('O extrato é de outra conta corrente.');
    }
    const importId = randomUUID();
    await this.dataSource.query(
      `INSERT INTO bank_statement_imports (id, tenant_id, bank_account_id, file_name, imported_by, line_count)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [importId, tenantId, input.bankAccountId, (input.fileName ?? 'extrato.txt').slice(0, 180), actorUserId, parsed.length],
    );
    const rules = await this.ruleRows(tenantId);
    const movements = await this.openMovements(tenantId, input.bankAccountId);
    const decisions = decideStatementMatches({
      lines: parsed,
      movements: movements.map((movement) => ({ id: movement.id, cents: Number(movement.cents), direction: movement.direction, postedOn: String(movement.postedOn).slice(0, 10) })),
      rules,
    });
    const seen = new Map<string, number>();
    let read = 0;
    let skipped = 0;
    for (const line of parsed) {
      const key = `${line.postedOn}|${line.direction}|${line.cents}|${line.historyCode}|${line.documentNo}|${line.history}`;
      const occurrence = (seen.get(key) ?? 0) + 1;
      seen.set(key, occurrence);
      const existing = await this.rows<{ count: string }>(
        `SELECT count(*)::text AS count FROM bank_statement_lines
          WHERE tenant_id = $1 AND bank_account_id = $2 AND posted_on = $3 AND direction = $4
            AND cents = $5 AND history_code = $6 AND document_no = $7 AND history_text = $8`,
        [tenantId, input.bankAccountId, line.postedOn, line.direction, line.cents, line.historyCode, line.documentNo, line.history],
      );
      if (Number(existing[0]?.count ?? 0) >= occurrence) {
        skipped += 1;
        continue;
      }
      const decision = decisions.find((item) => item.lineNo === line.lineNo);
      const outcome = await this.applyBankDecision(tenantId, actorUserId, input, line, decision?.status ?? 'pending', decision?.candidateId ?? null, rules);
      await this.dataSource.query(
        `INSERT INTO bank_statement_lines (
           id, tenant_id, import_id, bank_account_id, line_no, posted_on, direction, amount, cents,
           history_code, history_text, document_no, status, settlement_id, note, imported_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          randomUUID(), tenantId, importId, input.bankAccountId, line.lineNo, line.postedOn, line.direction,
          money(line.cents / 100), line.cents, line.historyCode, line.history || 'Lançamento', line.documentNo,
          outcome.status, outcome.settlementId, outcome.note, actorUserId,
        ],
      );
      read += 1;
    }
    return { read, skipped, ...(await this.bankBoard(tenantId, input.bankAccountId)) };
  }

  async matchBank(tenantId: string, actorUserId: string, lineId: string, settlementId: string) {
    const line = await this.bankLine(tenantId, lineId);
    await this.ledger.assertSegregation(tenantId, actorUserId, line.importedBy, 'Quem importou o extrato não confirma a conciliação.');
    const movements = await this.openMovements(tenantId, line.bankAccountId);
    const movement = movements.find((item) => item.id === settlementId);
    if (!movement || Number(movement.cents) !== line.cents || movement.direction !== line.direction) {
      throw new DomainValidationError('A liquidação precisa ter o mesmo valor, em centavos, e a mesma direção.');
    }
    await this.ledger.reconcile(tenantId, actorUserId, settlementId);
    await this.dataSource.query(
      `UPDATE bank_statement_lines SET status = 'matched', settlement_id = $3, note = NULL WHERE tenant_id = $1 AND id = $2`,
      [tenantId, lineId, settlementId],
    );
    return this.bankBoard(tenantId, line.bankAccountId);
  }

  async confirmBank(tenantId: string, actorUserId: string, lineId: string) {
    const line = await this.bankLine(tenantId, lineId);
    if (!line.settlementId) throw new DomainValidationError('Escolha a liquidação com o mesmo valor em centavos.');
    await this.ledger.assertSegregation(tenantId, actorUserId, line.importedBy, 'Quem importou o extrato não confirma a conciliação.');
    await this.ledger.reconcile(tenantId, actorUserId, line.settlementId);
    await this.dataSource.query(
      `UPDATE bank_statement_lines SET status = 'matched', note = NULL WHERE tenant_id = $1 AND id = $2`,
      [tenantId, lineId],
    );
    return this.bankBoard(tenantId, line.bankAccountId);
  }

  async cardSettings(tenantId: string) {
    const rows = await this.rows<{ toleranceDays: number }>(
      `SELECT tolerance_days AS "toleranceDays" FROM card_match_settings WHERE tenant_id = $1`,
      [tenantId],
    );
    return { toleranceDays: rows[0]?.toleranceDays ?? 1 };
  }

  async saveCardSettings(tenantId: string, actorUserId: string, toleranceDays: number) {
    const days = normalizeTolerance(toleranceDays);
    await this.dataSource.query(
      `INSERT INTO card_match_settings (tenant_id, tolerance_days, updated_at, updated_by)
       VALUES ($1, $2, now(), $3)
       ON CONFLICT (tenant_id) DO UPDATE SET tolerance_days = EXCLUDED.tolerance_days, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [tenantId, days, actorUserId],
    );
    return this.cardSettings(tenantId);
  }

  async cardBoard(tenantId: string, branchId: string) {
    const settings = await this.cardSettings(tenantId);
    const [lines, sales] = await Promise.all([
      this.rows(
        `SELECT id, posted_on AS "postedOn", nsu, authorization_code AS "authorization", brand, provider, amount, cents, status, note, payment_id AS "paymentId"
           FROM card_statement_lines WHERE tenant_id = $1 AND branch_id = $2
          ORDER BY posted_on DESC, line_no DESC LIMIT 300`,
        [tenantId, branchId],
      ),
      this.openCardSales(tenantId, branchId),
    ]);
    return { ...settings, lines, sales };
  }

  async importCard(tenantId: string, actorUserId: string, branchId: string, content: string) {
    await this.branchCompany(tenantId, branchId);
    const parsed = parseCardStatement(content);
    const settings = await this.cardSettings(tenantId);
    const sales = await this.openCardSales(tenantId, branchId);
    const decisions = decideCardMatches(
      parsed,
      sales.map((sale) => ({
        id: sale.id, cents: Number(sale.cents), postedOn: String(sale.postedOn).slice(0, 10),
        nsu: sale.nsu, authorization: sale.authorization, provider: sale.provider,
      })),
      settings.toleranceDays,
    );
    let read = 0;
    let skipped = 0;
    const seen = new Map<string, number>();
    for (const line of parsed) {
      const key = `${line.postedOn}|${line.nsu}|${line.authorization}|${line.cents}`;
      const occurrence = (seen.get(key) ?? 0) + 1;
      seen.set(key, occurrence);
      const existing = await this.rows<{ count: string }>(
        `SELECT count(*)::text AS count FROM card_statement_lines
          WHERE tenant_id = $1 AND branch_id = $2 AND posted_on = $3 AND nsu = $4 AND authorization_code = $5 AND cents = $6`,
        [tenantId, branchId, line.postedOn, line.nsu, line.authorization, line.cents],
      );
      if (Number(existing[0]?.count ?? 0) >= occurrence) {
        skipped += 1;
        continue;
      }
      const decision = decisions.find((item) => item.lineNo === line.lineNo);
      const sale = sales.find((item) => item.id === decision?.candidateId);
      let status = decision?.status ?? 'pending';
      let note: string | null = null;
      if (status === 'matched' && sale) {
        if (sale.createdBy === actorUserId) {
          status = 'suggested';
          note = 'Quem registrou a venda não confirma o arquivo da operadora.';
        } else {
          await this.dataSource.query(
            `UPDATE payment_records SET card_reconciled_at = now(), card_reconciled_by = $3 WHERE tenant_id = $1 AND id = $2`,
            [tenantId, sale.id, actorUserId],
          );
        }
      }
      await this.dataSource.query(
        `INSERT INTO card_statement_lines (
           id, tenant_id, branch_id, line_no, posted_on, nsu, authorization_code, brand, provider,
           amount, cents, status, payment_id, note, imported_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          randomUUID(), tenantId, branchId, line.lineNo, line.postedOn, line.nsu, line.authorization, line.brand,
          line.provider, money(line.cents / 100), line.cents, status, sale?.id ?? null, note, actorUserId,
        ],
      );
      read += 1;
    }
    return { read, skipped, ...(await this.cardBoard(tenantId, branchId)) };
  }

  async matchCard(tenantId: string, actorUserId: string, lineId: string, paymentId: string) {
    const line = await this.cardLine(tenantId, lineId);
    await this.ledger.assertSegregation(tenantId, actorUserId, line.importedBy, 'Quem importou o arquivo da operadora não confirma a conciliação.');
    const sales = await this.openCardSales(tenantId, line.branchId, paymentId);
    const sale = sales.find((item) => item.id === paymentId);
    if (!sale || Number(sale.cents) !== line.cents) throw new DomainValidationError('A venda precisa ter o mesmo valor, em centavos.');
    const nsu = line.nsu && sale.nsu && line.nsu === sale.nsu;
    const authorization = line.authorization && sale.authorization && line.authorization.toUpperCase() === sale.authorization.toUpperCase();
    if (!nsu && !authorization) throw new DomainValidationError('Informe o mesmo NSU ou a mesma autorização.');
    await this.ledger.assertSegregation(tenantId, actorUserId, sale.createdBy, 'Quem registrou a venda não concilia o cartão.');
    await this.dataSource.query(
      `UPDATE payment_records SET card_reconciled_at = now(), card_reconciled_by = $3 WHERE tenant_id = $1 AND id = $2`,
      [tenantId, paymentId, actorUserId],
    );
    await this.dataSource.query(
      `UPDATE card_statement_lines SET status = 'matched', payment_id = $3, note = NULL WHERE tenant_id = $1 AND id = $2`,
      [tenantId, lineId, paymentId],
    );
    return this.cardBoard(tenantId, line.branchId);
  }

  private async applyBankDecision(
    tenantId: string,
    actorUserId: string,
    input: { bankAccountId: string; branchId: string },
    line: { postedOn: string; direction: 'in' | 'out'; cents: number; historyCode: string; history: string },
    status: string,
    candidateId: string | null,
    rules: Array<HistoryRule & { createdBy: string; entryKind: StatementEntryKind; ledgerAccountId: string | null; financeGroupId: string | null }>,
  ) {
    const rule = rules.find((item) => item.historyCode === line.historyCode && item.direction === line.direction)
      ?? rules.find((item) => item.historyCode === line.historyCode && item.direction === 'both');
    if (status === 'generated' && rule?.action === 'generate') {
      try {
        const created = await this.ledger.recordStatementEntry(tenantId, {
          actorUserId, ruleOwnerId: rule.createdBy, branchId: input.branchId, bankAccountId: input.bankAccountId,
          direction: line.direction, cents: line.cents, postedOn: line.postedOn,
          memo: line.history || entryLabel(rule.entryKind),
          ledgerAccountId: rule.ledgerAccountId, financeGroupId: rule.financeGroupId, auto: rule.auto,
        });
        return { status: created.reconciled ? 'generated' : 'suggested', settlementId: created.settlementId, note: created.reconciled ? null : 'O lançamento foi gerado e aguarda confirmação.' };
      } catch (error) {
        return { status: 'pending', settlementId: null, note: error instanceof Error ? error.message : 'Não foi possível gerar o lançamento.' };
      }
    }
    if ((status === 'matched' || status === 'suggested') && candidateId) {
      if (status === 'matched') {
        try {
          await this.ledger.reconcile(tenantId, actorUserId, candidateId);
          return { status: 'matched', settlementId: candidateId, note: null };
        } catch (error) {
          return { status: 'suggested', settlementId: candidateId, note: error instanceof Error ? error.message : 'Aguarde outra pessoa confirmar.' };
        }
      }
      return { status: 'suggested', settlementId: candidateId, note: 'A regra pede confirmação antes de conciliar.' };
    }
    return {
      status: status === 'ambiguous' ? 'ambiguous' : 'pending',
      settlementId: null,
      note: status === 'ambiguous' ? 'Há mais de um lançamento com o mesmo valor. Escolha um.' : null,
    };
  }

  private async openMovements(tenantId: string, bankAccountId: string) {
    return this.rows<{ id: string; titleNo: string; cents: string; direction: 'in' | 'out'; postedOn: string }>(
      `SELECT s.id, t.title_no AS "titleNo", round(s.amount * 100)::text AS cents,
              CASE WHEN t.direction = 'receivable' THEN 'in' ELSE 'out' END AS direction,
              s.settled_at::date AS "postedOn"
         FROM finance_settlements s
         JOIN finance_titles t ON t.id = s.title_id
        WHERE s.tenant_id = $1 AND s.bank_account_id = $2 AND s.reconciled_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM bank_statement_lines l
             WHERE l.tenant_id = s.tenant_id AND l.settlement_id = s.id AND l.status IN ('matched', 'generated', 'suggested')
          )
        ORDER BY s.settled_at DESC`,
      [tenantId, bankAccountId],
    );
  }

  private async openCardSales(tenantId: string, branchId: string, paymentId?: string) {
    return this.rows<{ id: string; cents: string; postedOn: string; nsu: string; authorization: string; provider: string; createdBy: string; reference: string | null }>(
      `SELECT id, round(payment_amount * 100)::text AS cents,
              (received_at AT TIME ZONE 'America/Sao_Paulo')::date AS "postedOn",
              regexp_replace(COALESCE(nsu, ''), '\\D', '', 'g') AS nsu,
              COALESCE(authorization_code, '') AS authorization,
              COALESCE(payment_provider, '') AS provider,
              created_by AS "createdBy", payment_reference_no AS reference
         FROM payment_records
        WHERE tenant_id = $1 AND branch_id = $2 AND ($3::uuid IS NULL OR id = $3::uuid)
          AND payment_method = 'card' AND payment_direction = 'inbound'
          AND status IN ('received', 'settled') AND card_reconciled_at IS NULL
          AND (informed_modality IS NULL OR informed_modality = 'credit' OR confirmed_modality = 'credit')
          AND ($3::uuid IS NOT NULL OR NOT EXISTS (
            SELECT 1 FROM card_statement_lines l
             WHERE l.tenant_id = payment_records.tenant_id AND l.payment_id = payment_records.id AND l.status IN ('matched', 'suggested')
          ))
        ORDER BY received_at DESC`,
      [tenantId, branchId, paymentId ?? null],
    );
  }

  private async ruleRows(tenantId: string): Promise<Array<HistoryRule & { createdBy: string; entryKind: StatementEntryKind; ledgerAccountId: string | null; financeGroupId: string | null }>> {
    const rows = await this.rows<{
      historyCode: string; direction: 'in' | 'out' | 'both'; action: 'match' | 'generate'; auto: boolean;
      toleranceDays: number; createdBy: string; entryKind: StatementEntryKind; ledgerAccountId: string | null; financeGroupId: string | null;
    }>(
      `SELECT history_code AS "historyCode", direction, action, auto, tolerance_days AS "toleranceDays",
              created_by AS "createdBy", entry_kind AS "entryKind", ledger_account_id AS "ledgerAccountId",
              finance_group_id AS "financeGroupId"
         FROM reconciliation_rules WHERE tenant_id = $1 AND bank_code = $2`,
      [tenantId, ITAU_BANK_CODE],
    );
    return rows;
  }

  private async bank(tenantId: string, bankAccountId: string) {
    const rows = await this.rows<{ companyId: string; agency: string; accountNumber: string }>(
      `SELECT company_id AS "companyId", COALESCE(agency, '') AS agency, COALESCE(account_number, '') AS "accountNumber"
         FROM bank_accounts WHERE tenant_id = $1 AND id = $2 AND status = 'active'`,
      [tenantId, bankAccountId],
    );
    if (!rows[0]) throw new DomainValidationError('Conta corrente não encontrada.');
    return rows[0];
  }

  private async branchCompany(tenantId: string, branchId: string) {
    const rows = await this.rows<{ companyId: string }>(
      `SELECT company_id AS "companyId" FROM branches WHERE tenant_id = $1 AND id = $2`,
      [tenantId, branchId],
    );
    if (!rows[0]) throw new DomainValidationError('Filial não encontrada.');
    return rows[0].companyId;
  }

  private async bankLine(tenantId: string, lineId: string) {
    const rows = await this.rows<{ bankAccountId: string; importedBy: string; cents: number; direction: 'in' | 'out'; settlementId: string | null; status: string }>(
      `SELECT bank_account_id AS "bankAccountId", imported_by AS "importedBy", cents, direction, settlement_id AS "settlementId", status
         FROM bank_statement_lines WHERE tenant_id = $1 AND id = $2`,
      [tenantId, lineId],
    );
    if (!rows[0]) throw new DomainValidationError('Lançamento do extrato não encontrado.');
    return rows[0];
  }

  private async cardLine(tenantId: string, lineId: string) {
    const rows = await this.rows<{ branchId: string; importedBy: string; cents: number; nsu: string; authorization: string }>(
      `SELECT branch_id AS "branchId", imported_by AS "importedBy", cents, nsu, authorization_code AS authorization
         FROM card_statement_lines WHERE tenant_id = $1 AND id = $2`,
      [tenantId, lineId],
    );
    if (!rows[0]) throw new DomainValidationError('Venda da operadora não encontrada.');
    return rows[0];
  }

  private async rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await (this.dataSource as Queryable).query(sql, params)) as T[];
  }
}

function normalizeHistory(value: string): string {
  const trimmed = value.trim();
  if (!/^[0-9A-Za-z]{1,4}$/.test(trimmed)) throw new DomainValidationError('O código do histórico tem até 4 caracteres.');
  return /^\d+$/.test(trimmed) ? trimmed.padStart(4, '0') : trimmed.toUpperCase();
}

function normalizeKind(value: string): StatementEntryKind {
  if (!STATEMENT_ENTRY_KINDS.includes(value as StatementEntryKind)) throw new DomainValidationError('Informe o tipo de lançamento da tesouraria.');
  return value as StatementEntryKind;
}

function normalizeTolerance(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 5) throw new DomainValidationError('A tolerância de data vai de 0 a 5 dias.');
  return value;
}

function entryLabel(kind: StatementEntryKind): string {
  const labels: Record<StatementEntryKind, string> = {
    tarifa: 'Tarifa bancária', rendimento: 'Rendimento', imposto: 'Imposto',
    transferencia: 'Transferência', recebimento_operadora: 'Recebimento da operadora', outro: 'Lançamento do extrato',
  };
  return labels[kind];
}
