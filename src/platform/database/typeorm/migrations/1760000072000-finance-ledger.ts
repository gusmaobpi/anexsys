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

export class FinanceLedger1760000072000 implements MigrationInterface {
  name = 'FinanceLedger1760000072000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS finance_settings (
        tenant_id uuid PRIMARY KEY,
        enabled boolean NOT NULL DEFAULT false,
        segregation_waived boolean NOT NULL DEFAULT false,
        waiver_reason text NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid NULL
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS chart_models (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        code varchar(4) NOT NULL,
        name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        UNIQUE (tenant_id, code)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ledger_accounts (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        chart_model_id uuid NOT NULL,
        code varchar(32) NOT NULL,
        name text NOT NULL,
        parent_id uuid NULL,
        nature varchar(20) NOT NULL,
        cost_center_rule varchar(20) NOT NULL DEFAULT 'optional',
        analytical boolean NOT NULL DEFAULT true,
        referential_code varchar(32) NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        UNIQUE (chart_model_id, code),
        CONSTRAINT chk_ledger_accounts_nature CHECK (nature IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
        CONSTRAINT chk_ledger_accounts_cost_center CHECK (cost_center_rule IN ('required', 'optional', 'specific'))
      )
    `);
    await queryRunner.query(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS chart_model_id uuid`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS cost_centers (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        company_id uuid NOT NULL,
        code varchar(20) NOT NULL,
        name text NOT NULL,
        status varchar(20) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        UNIQUE (company_id, code)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS account_cost_centers (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        ledger_account_id uuid NOT NULL,
        company_id uuid NOT NULL,
        cost_center_id uuid NOT NULL,
        UNIQUE (ledger_account_id, company_id)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS finance_groups (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        chart_model_id uuid NOT NULL,
        kind varchar(20) NOT NULL,
        name text NOT NULL,
        result_account_id uuid NOT NULL,
        cashflow_name text NOT NULL,
        tax_account_id uuid NULL,
        irrf_rate numeric(8,4) NOT NULL DEFAULT 0,
        csrf_rate numeric(8,4) NOT NULL DEFAULT 0,
        iss_rate numeric(8,4) NOT NULL DEFAULT 0,
        inss_rate numeric(8,4) NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        CONSTRAINT chk_finance_groups_kind CHECK (kind IN ('revenue', 'expense'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS expense_types (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        name text NOT NULL,
        value_kind varchar(20) NOT NULL,
        status varchar(20) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        CONSTRAINT chk_expense_types_kind CHECK (value_kind IN ('fixed', 'variable'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS bank_accounts (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        company_id uuid NOT NULL,
        name text NOT NULL,
        bank_name text NOT NULL DEFAULT '',
        agency varchar(20) NOT NULL DEFAULT '',
        account_number varchar(30) NOT NULL DEFAULT '',
        ledger_account_id uuid NULL,
        status varchar(20) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS partner_accounts (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        chart_model_id uuid NOT NULL,
        party_type varchar(20) NOT NULL,
        party_id uuid NOT NULL,
        ledger_account_id uuid NOT NULL,
        finance_group_id uuid NOT NULL,
        tax_account_id uuid NULL,
        irrf_rate numeric(8,4) NULL,
        csrf_rate numeric(8,4) NULL,
        iss_rate numeric(8,4) NULL,
        inss_rate numeric(8,4) NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid NOT NULL,
        UNIQUE (chart_model_id, party_type, party_id),
        CONSTRAINT chk_partner_accounts_party CHECK (party_type IN ('customer', 'supplier'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS finance_titles (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        company_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        direction varchar(20) NOT NULL,
        title_no varchar(50) NOT NULL,
        source_type varchar(20) NOT NULL,
        source_id uuid NOT NULL,
        party_type varchar(20) NOT NULL,
        party_id uuid NOT NULL,
        issue_date date NOT NULL,
        due_date date NOT NULL,
        amount numeric(18,2) NOT NULL,
        retention_amount numeric(18,2) NOT NULL DEFAULT 0,
        balance numeric(18,2) NOT NULL,
        fiscal_document_no varchar(60) NULL,
        memo text NULL,
        status varchar(20) NOT NULL DEFAULT 'open',
        finance_group_id uuid NULL,
        journal_status varchar(20) NOT NULL DEFAULT 'pending',
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, title_no),
        CONSTRAINT chk_finance_titles_direction CHECK (direction IN ('receivable', 'payable')),
        CONSTRAINT chk_finance_titles_source CHECK (source_type IN ('os', 'purchase', 'contract', 'manual')),
        CONSTRAINT chk_finance_titles_party CHECK (party_type IN ('customer', 'supplier')),
        CONSTRAINT chk_finance_titles_status CHECK (status IN ('open', 'to_complete', 'partial', 'settled', 'cancelled'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS finance_settlements (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        title_id uuid NOT NULL,
        bank_account_id uuid NULL,
        payment_id uuid NULL,
        amount numeric(18,2) NOT NULL,
        settled_at timestamptz NOT NULL DEFAULT now(),
        settled_by uuid NOT NULL,
        reconciled_at timestamptz NULL,
        reconciled_by uuid NULL
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS journal_entries (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        company_id uuid NOT NULL,
        source_type varchar(20) NOT NULL,
        source_id uuid NOT NULL,
        entry_date date NOT NULL,
        memo text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        UNIQUE (tenant_id, source_type, source_id)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS journal_lines (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        entry_id uuid NOT NULL,
        ledger_account_id uuid NOT NULL,
        cost_center_id uuid NULL,
        debit numeric(18,2) NOT NULL DEFAULT 0,
        credit numeric(18,2) NOT NULL DEFAULT 0
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS purchase_contracts (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        company_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        supplier_id uuid NOT NULL,
        expense_type_id uuid NOT NULL,
        contract_no varchar(30) NOT NULL,
        amount numeric(18,2) NULL,
        starts_on date NOT NULL,
        ends_on date NULL,
        index_kind varchar(20) NOT NULL,
        index_percent numeric(8,4) NOT NULL DEFAULT 0,
        renewal varchar(20) NOT NULL,
        next_adjustment_on date NULL,
        status varchar(20) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, contract_no),
        CONSTRAINT chk_purchase_contracts_index CHECK (index_kind IN ('ipca', 'igpm', 'inpc', 'percent')),
        CONSTRAINT chk_purchase_contracts_renewal CHECK (renewal IN ('notice', 'automatic')),
        CONSTRAINT chk_purchase_contracts_status CHECK (status IN ('active', 'ended', 'cancelled'))
      )
    `);
    await queryRunner.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS order_no varchar(30)`);
    await queryRunner.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS public_token uuid`);
    await queryRunner.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS sent_by uuid`);
    await queryRunner.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_by uuid`);
    await queryRunner.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_at timestamptz`);
    await queryRunner.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS fiscal_document_no varchar(60)`);
    await queryRunner.query(`ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS unit_price numeric(18,4)`);
    await queryRunner.query(`ALTER TABLE purchase_orders DROP CONSTRAINT IF EXISTS chk_purchase_orders_status`);
    await queryRunner.query(`
      ALTER TABLE purchase_orders
      ADD CONSTRAINT chk_purchase_orders_status
      CHECK (status IN ('draft', 'sent', 'answered', 'approved', 'received', 'cancelled'))
    `);
    await queryRunner.query(`
      WITH numbered AS (
        SELECT id, tenant_id, row_number() OVER (PARTITION BY tenant_id ORDER BY created_at, id) AS n
        FROM purchase_orders
        WHERE order_no IS NULL
      )
      UPDATE purchase_orders AS orders
         SET order_no = 'PC-' || lpad((
           COALESCE((
             SELECT max(substring(existing.order_no from 4)::int)
               FROM purchase_orders existing
              WHERE existing.tenant_id = numbered.tenant_id
                AND existing.order_no ~ '^PC-[0-9]+$'
           ), 0) + numbered.n
         )::text, 6, '0')
        FROM numbered
       WHERE orders.id = numbered.id
    `);
    for (const table of [
      'finance_settings',
      'chart_models',
      'ledger_accounts',
      'cost_centers',
      'account_cost_centers',
      'finance_groups',
      'expense_types',
      'bank_accounts',
      'partner_accounts',
      'finance_titles',
      'finance_settlements',
      'journal_entries',
      'journal_lines',
      'purchase_contracts',
    ]) {
      await queryRunner.query(RLS(table));
    }
    await queryRunner.query(`
      INSERT INTO permissions (id, tenant_id, code, display_name, description, created_by, updated_by)
      SELECT gen_random_uuid(), sample.tenant_id, needed.code, needed.display_name, needed.description,
             sample.created_by, sample.created_by
      FROM (
        SELECT DISTINCT ON (tenant_id) tenant_id, created_by FROM permissions ORDER BY tenant_id, created_at
      ) sample
      CROSS JOIN (
        VALUES
          ('finance.master', 'Parâmetros financeiros', 'Plano, grupos, contas correntes e vínculo contábil'),
          ('finance.ap.write', 'Lançar título', 'Grava contrato, despesa e complemento de valor variável'),
          ('finance.settle', 'Liquidar título', 'Informa a conta corrente e baixa o título'),
          ('finance.reconcile', 'Conciliar banco', 'Confere a liquidação com o extrato'),
          ('purchase.quote', 'Cotar compra', 'Edita o pedido e envia a cotação'),
          ('purchase.approve', 'Aprovar compra', 'Aprova o pedido e gera o título a pagar'),
          ('purchase.fulfill', 'Atender pedido', 'Registra a nota de entrada e o estoque')
      ) AS needed(code, display_name, description)
      WHERE NOT EXISTS (
        SELECT 1 FROM permissions existing
        WHERE existing.tenant_id = sample.tenant_id AND existing.code = needed.code
      )
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (id, tenant_id, role_id, permission_id, created_by, updated_by)
      SELECT gen_random_uuid(), r.tenant_id, r.id, p.id, r.created_by, r.created_by
      FROM roles r
      JOIN permissions p ON p.tenant_id = r.tenant_id
      JOIN (
        VALUES
          ('MASTER_ADMINISTRATOR', 'finance.read'),
          ('MASTER_ADMINISTRATOR', 'finance.write'),
          ('MASTER_ADMINISTRATOR', 'finance.master'),
          ('MASTER_ADMINISTRATOR', 'finance.ap.write'),
          ('MASTER_ADMINISTRATOR', 'finance.settle'),
          ('MASTER_ADMINISTRATOR', 'finance.reconcile'),
          ('MASTER_ADMINISTRATOR', 'purchase.quote'),
          ('MASTER_ADMINISTRATOR', 'purchase.approve'),
          ('MASTER_ADMINISTRATOR', 'purchase.fulfill'),
          ('GERENTE', 'finance.master'),
          ('GERENTE', 'finance.ap.write'),
          ('GERENTE', 'finance.settle'),
          ('GERENTE', 'finance.reconcile'),
          ('GERENTE', 'purchase.quote'),
          ('GERENTE', 'purchase.approve'),
          ('GERENTE', 'purchase.fulfill')
      ) AS needed(role_code, code) ON upper(r.code) = needed.role_code AND p.code = needed.code
      WHERE NOT EXISTS (
        SELECT 1 FROM role_permissions existing
        WHERE existing.role_id = r.id AND existing.permission_id = p.id
      )
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (id, tenant_id, role_id, permission_id, created_by, updated_by)
      SELECT gen_random_uuid(), r.tenant_id, r.id, target.id, r.created_by, r.created_by
      FROM roles r
      JOIN role_permissions link ON link.role_id = r.id
      JOIN permissions held ON held.id = link.permission_id AND held.code = 'finance.write'
      JOIN permissions target ON target.tenant_id = r.tenant_id
        AND target.code IN ('finance.master', 'finance.ap.write', 'finance.settle', 'finance.reconcile')
      WHERE NOT EXISTS (
        SELECT 1 FROM role_permissions existing
        WHERE existing.role_id = r.id AND existing.permission_id = target.id
      )
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (id, tenant_id, role_id, permission_id, created_by, updated_by)
      SELECT gen_random_uuid(), r.tenant_id, r.id, target.id, r.created_by, r.created_by
      FROM roles r
      JOIN role_permissions link ON link.role_id = r.id
      JOIN permissions held ON held.id = link.permission_id AND held.code = 'stock.write'
      JOIN permissions target ON target.tenant_id = r.tenant_id
        AND target.code IN ('purchase.quote', 'purchase.approve', 'purchase.fulfill')
      WHERE NOT EXISTS (
        SELECT 1 FROM role_permissions existing
        WHERE existing.role_id = r.id AND existing.permission_id = target.id
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS purchase_contracts');
    await queryRunner.query('DROP TABLE IF EXISTS journal_lines');
    await queryRunner.query('DROP TABLE IF EXISTS journal_entries');
    await queryRunner.query('DROP TABLE IF EXISTS finance_settlements');
    await queryRunner.query('DROP TABLE IF EXISTS finance_titles');
    await queryRunner.query('DROP TABLE IF EXISTS partner_accounts');
    await queryRunner.query('DROP TABLE IF EXISTS bank_accounts');
    await queryRunner.query('DROP TABLE IF EXISTS expense_types');
    await queryRunner.query('DROP TABLE IF EXISTS finance_groups');
    await queryRunner.query('DROP TABLE IF EXISTS account_cost_centers');
    await queryRunner.query('DROP TABLE IF EXISTS cost_centers');
    await queryRunner.query('DROP TABLE IF EXISTS ledger_accounts');
    await queryRunner.query('DROP TABLE IF EXISTS chart_models');
    await queryRunner.query('DROP TABLE IF EXISTS finance_settings');
  }
}
