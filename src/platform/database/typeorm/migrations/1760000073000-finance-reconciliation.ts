import { MigrationInterface, QueryRunner } from 'typeorm';

const RLS = (table: string) => `
  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anexsys_app') THEN
      GRANT SELECT, INSERT, UPDATE, DELETE ON ${table} TO anexsys_app;
      ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS tenant_isolation ON ${table};
      CREATE POLICY tenant_isolation ON ${table}
        USING (
          current_setting('app.rls_bypass', true) = 'on'
          OR tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        )
        WITH CHECK (
          current_setting('app.rls_bypass', true) = 'on'
          OR tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        );
    END IF;
  END
  $$
`;

export class FinanceReconciliation1760000073000 implements MigrationInterface {
  name = 'FinanceReconciliation1760000073000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE finance_titles ALTER COLUMN party_id DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE finance_titles DROP CONSTRAINT IF EXISTS chk_finance_titles_source`);
    await queryRunner.query(`
      ALTER TABLE finance_titles
        ADD CONSTRAINT chk_finance_titles_source
        CHECK (source_type IN ('os', 'purchase', 'contract', 'manual', 'statement'))
    `);
    await queryRunner.query(`ALTER TABLE payment_records ADD COLUMN IF NOT EXISTS card_reconciled_at timestamptz NULL`);
    await queryRunner.query(`ALTER TABLE payment_records ADD COLUMN IF NOT EXISTS card_reconciled_by uuid NULL`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS reconciliation_rules (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        bank_code varchar(3) NOT NULL DEFAULT '341',
        history_code varchar(4) NOT NULL,
        direction varchar(10) NOT NULL,
        action varchar(10) NOT NULL,
        entry_kind varchar(40) NOT NULL,
        auto boolean NOT NULL DEFAULT true,
        tolerance_days integer NOT NULL DEFAULT 0,
        finance_group_id uuid NULL,
        ledger_account_id uuid NULL,
        created_by uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, bank_code, history_code, direction),
        CONSTRAINT chk_reconciliation_rules_direction CHECK (direction IN ('in', 'out', 'both')),
        CONSTRAINT chk_reconciliation_rules_action CHECK (action IN ('match', 'generate'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS bank_statement_imports (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        bank_account_id uuid NOT NULL,
        file_name varchar(180) NOT NULL,
        imported_by uuid NOT NULL,
        imported_at timestamptz NOT NULL DEFAULT now(),
        line_count integer NOT NULL DEFAULT 0
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS bank_statement_lines (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        import_id uuid NOT NULL,
        bank_account_id uuid NOT NULL,
        line_no integer NOT NULL,
        posted_on date NOT NULL,
        direction varchar(10) NOT NULL,
        amount numeric(18,2) NOT NULL,
        cents integer NOT NULL,
        history_code varchar(4) NOT NULL,
        history_text text NOT NULL,
        document_no text NOT NULL DEFAULT '',
        status varchar(20) NOT NULL,
        settlement_id uuid NULL,
        note text NULL,
        imported_by uuid NOT NULL,
        CONSTRAINT chk_bank_statement_lines_direction CHECK (direction IN ('in', 'out')),
        CONSTRAINT chk_bank_statement_lines_status CHECK (status IN ('pending', 'suggested', 'matched', 'generated', 'ambiguous'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS card_match_settings (
        tenant_id uuid PRIMARY KEY,
        tolerance_days integer NOT NULL DEFAULT 1,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid NULL
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS card_statement_lines (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        line_no integer NOT NULL,
        posted_on date NOT NULL,
        nsu varchar(40) NOT NULL DEFAULT '',
        authorization_code varchar(60) NOT NULL DEFAULT '',
        brand varchar(30) NOT NULL DEFAULT '',
        provider varchar(30) NOT NULL DEFAULT '',
        amount numeric(18,2) NOT NULL,
        cents integer NOT NULL,
        status varchar(20) NOT NULL,
        payment_id uuid NULL,
        note text NULL,
        imported_by uuid NOT NULL,
        imported_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_card_statement_lines_status CHECK (status IN ('pending', 'suggested', 'matched', 'ambiguous'))
      )
    `);
    for (const table of ['reconciliation_rules', 'bank_statement_imports', 'bank_statement_lines', 'card_match_settings', 'card_statement_lines']) {
      await queryRunner.query(RLS(table));
    }
    await queryRunner.query(`
      INSERT INTO permissions (id, tenant_id, code, display_name, description, created_at, created_by, updated_at, updated_by)
      SELECT gen_random_uuid(), sample.tenant_id, needed.code, needed.display_name, needed.description, now(), sample.created_by, now(), sample.created_by
      FROM (
        SELECT DISTINCT ON (tenant_id) tenant_id, created_by
        FROM permissions
        WHERE created_by IS NOT NULL
        ORDER BY tenant_id, created_at
      ) sample
      CROSS JOIN (
        VALUES ('finance.statement.import', 'Importar extrato', 'Lê o extrato Febraban ou o arquivo da operadora')
      ) AS needed(code, display_name, description)
      WHERE NOT EXISTS (
        SELECT 1 FROM permissions existing
        WHERE existing.tenant_id = sample.tenant_id AND existing.code = needed.code
      )
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (id, tenant_id, role_id, permission_id, created_by, updated_by)
      SELECT gen_random_uuid(), r.tenant_id, r.id, p.id, sample.created_by, sample.created_by
      FROM roles r
      JOIN permissions p ON p.tenant_id = r.tenant_id AND p.code = 'finance.statement.import'
      JOIN (
        SELECT DISTINCT ON (tenant_id) tenant_id, created_by
        FROM permissions WHERE created_by IS NOT NULL
        ORDER BY tenant_id, created_at
      ) sample ON sample.tenant_id = r.tenant_id
      WHERE upper(r.code) IN ('MASTER_ADMINISTRATOR', 'GERENTE')
        AND NOT EXISTS (
          SELECT 1 FROM role_permissions existing
          WHERE existing.role_id = r.id AND existing.permission_id = p.id
        )
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (id, tenant_id, role_id, permission_id, created_by, updated_by)
      SELECT gen_random_uuid(), r.tenant_id, r.id, target.id, sample.created_by, sample.created_by
      FROM roles r
      JOIN role_permissions link ON link.role_id = r.id
      JOIN permissions held ON held.id = link.permission_id AND held.code = 'finance.reconcile'
      JOIN permissions target ON target.tenant_id = r.tenant_id AND target.code = 'finance.statement.import'
      JOIN (
        SELECT DISTINCT ON (tenant_id) tenant_id, created_by
        FROM permissions WHERE created_by IS NOT NULL
        ORDER BY tenant_id, created_at
      ) sample ON sample.tenant_id = r.tenant_id
      WHERE NOT EXISTS (
        SELECT 1 FROM role_permissions existing
        WHERE existing.role_id = r.id AND existing.permission_id = target.id
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS card_statement_lines');
    await queryRunner.query('DROP TABLE IF EXISTS card_match_settings');
    await queryRunner.query('DROP TABLE IF EXISTS bank_statement_lines');
    await queryRunner.query('DROP TABLE IF EXISTS bank_statement_imports');
    await queryRunner.query('DROP TABLE IF EXISTS reconciliation_rules');
  }
}
